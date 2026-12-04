import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Live, Overview, Report } from "@/lib/analytics/types";

/**
 * Runs supabase/analytics.sql in a real (in-process) Postgres and checks that the report
 * functions leave bots and unconfirmed views out of every number, unless asked not to.
 */

const ROOT = resolve(__dirname, "../..");
const ANALYTICS_SQL = readFileSync(resolve(ROOT, "supabase/analytics.sql"), "utf8");
const BACKFILL_SQL = readFileSync(resolve(ROOT, "supabase/analytics_bots_backfill.sql"), "utf8");

/** What Supabase and supabase/schema.sql provide that analytics.sql relies on. */
const SUPABASE_STUBS = `
  create schema if not exists extensions;
  create role anon;
  create role authenticated;
  create function public.is_admin() returns boolean language sql as 'select true';
`;

let db: PGlite;
let n = 0;

function uuid() {
  n += 1;
  return `00000000-0000-4000-8000-${n.toString().padStart(12, "0")}`;
}

async function view(opts: {
  ip: string;
  path: string;
  source: string;
  city: string;
  bot?: "ua" | "datacenter";
}) {
  const id = uuid();
  await db.query(
    `select public.analytics_record_view(
       p_id => $1, p_ip => $2, p_user_agent => 'test', p_path => $3, p_battle => null,
       p_source => $4, p_referrer => null, p_utm_campaign => null, p_country => 'XX',
       p_region => null, p_city => $5, p_lat => 41.3, p_lng => 19.8,
       p_device => 'Mobile', p_browser => 'Safari', p_os => 'iOS',
       p_is_bot => $6, p_bot_reason => $7
     )`,
    [id, opts.ip, opts.path, opts.source, opts.city, opts.bot !== undefined, opts.bot ?? null],
  );
  return id;
}

const confirm = (id: string) => db.query("select public.analytics_confirm_view($1)", [id]);
const ping = (id: string, seconds: number, scroll: number, confirmed = false) =>
  db.query("select public.analytics_record_ping($1, $2, $3, $4)", [id, seconds, scroll, confirmed]);

async function call<T>(sql: string, params: unknown[] = []): Promise<T> {
  const result = await db.query<{ r: T }>(`select ${sql} as r`, params);
  return result.rows[0].r;
}

const report = (includeBots: boolean) => call<Report>("public.analytics_report('24h', 'UTC', $1)", [includeBots]);
const overview = (includeBots: boolean) => call<Overview>("public.analytics_overview('UTC', $1)", [includeBots]);
const live = (includeBots: boolean) => call<Live>("public.analytics_live($1)", [includeBots]);

async function row(id: string) {
  const result = await db.query<{ is_bot: boolean; bot_reason: string | null; confirmed: boolean }>(
    "select is_bot, bot_reason, confirmed from public.page_views where id = $1",
    [id],
  );
  return result.rows[0];
}

const names = (list: { name: string }[]) => list.map((item) => item.name).sort();

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_STUBS);
  await db.exec(ANALYTICS_SQL);
  // The file promises it is safe to run again.
  await db.exec(ANALYTICS_SQL);
});

describe("bot flags and confirmation", () => {
  it("starts a person's view unconfirmed, and confirms it", async () => {
    const id = await view({ ip: "10.9.0.1", path: "/x", source: "Direct", city: "Tirana" });
    expect(await row(id)).toEqual({ is_bot: false, bot_reason: "unconfirmed", confirmed: false });

    await confirm(id);
    expect(await row(id)).toEqual({ is_bot: false, bot_reason: null, confirmed: true });
  });

  it("confirms on a ping that says the reader interacted, not on time alone", async () => {
    const id = await view({ ip: "10.9.0.2", path: "/x", source: "Direct", city: "Tirana" });
    // Seconds are rounded by the page (1.6 s arrives as 2), so they don't confirm by themselves.
    await ping(id, 2, 35);
    expect(await row(id)).toEqual({ is_bot: false, bot_reason: "unconfirmed", confirmed: false });

    await ping(id, 3, 35, true);
    expect(await row(id)).toEqual({ is_bot: false, bot_reason: null, confirmed: true });

    // Later pings without the flag don't undo it.
    await ping(id, 20, 50);
    expect((await row(id)).confirmed).toBe(true);
  });

  it("keeps a bot a bot even if its page confirms", async () => {
    const id = await view({ ip: "10.9.0.4", path: "/x", source: "Facebook", city: "Luleå", bot: "datacenter" });
    expect(await row(id)).toEqual({ is_bot: true, bot_reason: "datacenter", confirmed: false });
    await confirm(id);
    expect(await row(id)).toEqual({ is_bot: true, bot_reason: "datacenter", confirmed: true });
  });

  afterAll(async () => {
    await db.exec("delete from public.page_views");
  });
});

describe("reports", () => {
  beforeAll(async () => {
    // Two people: one reads two pages (from Instagram), one reads one page (from Google).
    const a1 = await view({ ip: "10.0.0.1", path: "/a", source: "Instagram", city: "Tirana" });
    const a2 = await view({ ip: "10.0.0.1", path: "/b", source: "Internal", city: "Tirana" });
    const b1 = await view({ ip: "10.0.0.2", path: "/c", source: "Google", city: "Durrës" });
    await confirm(a1);
    await ping(a2, 5, 60, true);
    await ping(b1, 0, 20, true);

    // Bots, all arriving from Facebook in data-centre towns.
    const crawler = await view({ ip: "10.0.0.3", path: "/a", source: "Facebook", city: "Prineville", bot: "ua" });
    const scanner = await view({ ip: "10.0.0.4", path: "/d", source: "Facebook", city: "Clonee", bot: "datacenter" });
    await confirm(crawler);
    await confirm(scanner);
    // A "phone" that opened the page and closed it at once: never confirmed.
    const unconfirmed = await view({ ip: "10.0.0.5", path: "/e", source: "Facebook", city: "Fort Worth" });
    await ping(unconfirmed, 0, 40);
  });

  it("leaves bots and unconfirmed views out of visitors, views and bounce rate", async () => {
    const { totals } = await report(false);
    expect(totals.visitors).toBe(2);
    expect(totals.views).toBe(3);
    expect(totals.bounceRate).toBe(50);
    expect(totals.viewsPerVisitor).toBe(1.5);
  });

  it("leaves them out of sources, cities, landing pages, pages and countries", async () => {
    const r = await report(false);
    expect(names(r.sources)).toEqual(["Google", "Instagram"]);
    expect(names(r.cities)).toEqual(["Durrës", "Tirana"]);
    expect(r.landing.map((l) => l.path).sort()).toEqual(["/a", "/c"]);
    expect(r.pages.find((p) => p.path === "/a")?.views).toBe(1);
    expect(r.pages.map((p) => p.path)).not.toContain("/d");
    expect(r.countries).toEqual([{ code: "XX", visitors: 2, views: 3 }]);
    expect(r.series.reduce((sum, s) => sum + s.views, 0)).toBe(3);
    expect(r.heat.reduce((sum, h) => sum + h.views, 0)).toBe(3);
  });

  it("leaves them out of the overview and the live view", async () => {
    const o = await overview(false);
    expect(o["24h"]).toMatchObject({ visitors: 2, views: 3 });
    expect(o.live).toBe(2);

    const l = await live(false);
    expect(l.online).toHaveLength(2);
    expect(l.recent).toHaveLength(3);
    expect(l.recent.every((v) => !v.isBot && v.confirmed)).toBe(true);
    expect(l.perMinute.reduce((sum, v) => sum + v, 0)).toBe(3);
  });

  it("includes everything when asked", async () => {
    const r = await report(true);
    expect(r.totals.visitors).toBe(5);
    expect(r.totals.views).toBe(6);
    expect(r.totals.bounceRate).toBe(80);
    expect(names(r.sources)).toEqual(["Facebook", "Google", "Instagram"]);
    expect(r.sources.find((s) => s.name === "Facebook")?.visitors).toBe(3);
    expect(names(r.cities)).toEqual(["Clonee", "Durrës", "Fort Worth", "Prineville", "Tirana"]);
    expect(r.landing.map((l) => l.path).sort()).toEqual(["/a", "/c", "/d", "/e"]);
    expect(r.landing.find((l) => l.path === "/a")?.visitors).toBe(2);

    const o = await overview(true);
    expect(o["24h"]).toMatchObject({ visitors: 5, views: 6 });

    const l = await live(true);
    expect(l.recent).toHaveLength(6);
    expect(l.recent.filter((v) => v.isBot).map((v) => v.botReason).sort()).toEqual(["datacenter", "ua"]);
    expect(l.recent.filter((v) => !v.confirmed).map((v) => v.botReason)).toEqual(["unconfirmed"]);
  });
});

describe("backfill", () => {
  it("marks older views with 0 seconds and 0 scroll as unconfirmed, and nothing else", async () => {
    await db.exec("delete from public.page_views");
    const old = (id: string, seconds: number, scroll: number) =>
      db.query(
        `insert into public.page_views (id, visitor, path, created_at, seconds, scroll, confirmed)
         values ($1, $2, '/old', now() - interval '3 days', $3, $4, true)`,
        [id, `old-${id}`, seconds, scroll],
      );

    const silent = uuid();
    const scrolled = uuid();
    const stayed = uuid();
    await old(silent, 0, 0);
    await old(scrolled, 0, 35);
    await old(stayed, 12, 0);
    // A view since bot filtering began, confirmed by a key press before any ping: left alone.
    const recent = await view({ ip: "10.0.0.9", path: "/new", source: "Direct", city: "Tirana" });
    await confirm(recent);

    await db.exec(BACKFILL_SQL);
    // Safe to run again.
    await db.exec(BACKFILL_SQL);

    expect(await row(silent)).toEqual({ is_bot: false, bot_reason: "unconfirmed", confirmed: false });
    expect(await row(scrolled)).toEqual({ is_bot: false, bot_reason: null, confirmed: true });
    expect(await row(stayed)).toEqual({ is_bot: false, bot_reason: null, confirmed: true });
    expect(await row(recent)).toEqual({ is_bot: false, bot_reason: null, confirmed: true });
  });
});
