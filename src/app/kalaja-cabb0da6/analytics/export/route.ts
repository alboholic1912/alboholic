import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { labelsFor } from "@/lib/analytics/labels";
import { SITE_NAME } from "@/lib/site";
import { RANGES, includeBotsParam, type Overview, type Range, type Report } from "@/lib/analytics/types";

const PAGE = 1000;
const MAX_ROWS = 50_000;

type Row = {
  created_at: string;
  visitor: string;
  path: string;
  battle: string | null;
  source: string;
  referrer: string | null;
  utm_campaign: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  seconds: number;
  scroll: number;
  is_bot: boolean;
  bot_reason: string | null;
  confirmed: boolean;
};

/** "2026-12-04 18:05:09" in the given time zone. */
function localTime(iso: string, format: Intl.DateTimeFormat) {
  return format.format(new Date(iso)).replace("T", " ");
}

/**
 * The Analytics page's numbers for one range (?range=24h|7d|30d, ?tz=Europe/Tirane) as a
 * JSON file to hand to an AI: the summary report plus every page view in the range. Bots and
 * unconfirmed views are left out of both unless ?include_bots=1.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const range: Range = RANGES.includes(params.get("range") as Range) ? (params.get("range") as Range) : "7d";
  const tz = (params.get("tz") ?? "UTC").slice(0, 64);
  const includeBots = includeBotsParam(params);

  const supabase = await createClient();
  const [overview, report] = await Promise.all([
    supabase.rpc("analytics_overview", { p_tz: tz, p_include_bots: includeBots }),
    supabase.rpc("analytics_report", { p_range: range, p_tz: tz, p_include_bots: includeBots }),
  ]);
  const error = overview.error ?? report.error;
  if (error) {
    return Response.json({ error: error.message }, { status: error.code === "42501" ? 403 : 500 });
  }

  const summary = report.data as Report;

  const rows: Row[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    let query = supabase
      .from("page_views")
      .select(
        "created_at, visitor, path, battle, source, referrer, utm_campaign, country, region, city, device, browser, os, seconds, scroll, is_bot, bot_reason, confirmed",
      )
      .gte("created_at", summary.since);
    if (!includeBots) query = query.eq("is_bot", false).eq("confirmed", true);
    const { data, error: rowsError } = await query
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (rowsError) return Response.json({ error: rowsError.message }, { status: 500 });
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < PAGE) break;
  }

  const labels = await labelsFor(
    supabase,
    [...rows.map((r) => r.path), ...summary.pages.map((p) => p.path), ...summary.landing.map((p) => p.path)],
    [...rows.flatMap((r) => (r.battle ? [r.battle] : [])), ...summary.battles.map((b) => b.slug)],
  );

  const format = new Intl.DateTimeFormat("sv-SE", {
    timeZone: summary.tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const exportedAt = new Date().toISOString();

  const body = {
    about: {
      site: SITE_NAME,
      exportedAt: localTime(exportedAt, format),
      range,
      includeBots,
      timeZone: summary.tz,
      since: localTime(summary.since, format),
      pageViewCount: rows.length,
      truncated: rows.length >= MAX_ROWS,
      notes: [
        "Anonymous, cookieless visitor counting. 'visitor' is a code that changes every day, so the same person gets a new code each day; within one day it groups one reader's page views into a visit.",
        "All times are local to timeZone.",
        "seconds = time the page was on screen; scroll = how far down the page the reader got (0-100).",
        "source = where the first page of the visit came from (Instagram, Google, Direct, or a referring site).",
        "bounceRate = % of visitors who saw only one page. prevTotals and the overview's prev* fields cover the period of equal length just before.",
        "battle = the battle opened on the Battles map (/battles?battle=...), if any.",
        "Towns and countries are approximate, from the visitor's network.",
        includeBots
          ? "Bots are included. isBot = a crawler or script by its user agent (botReason 'ua') or a visit from a cloud or hosting network ('datacenter'). confirmed = the page reported a person (2 seconds on screen, or a scroll, pointer, touch or key press); unconfirmed views have botReason 'unconfirmed'. The normal numbers count only views that are not bots and are confirmed."
          : "Bots are left out: crawlers and scripts by their user agent, visits from cloud and hosting networks, and views where no person showed up (no scroll, pointer, touch or key press, and under 2 seconds on screen). Export with include_bots=1 to see them.",
      ],
    },
    overview: overview.data as Overview,
    summary: {
      ...summary,
      pages: summary.pages.map((p) => ({ title: labels[p.path] ?? null, ...p })),
      landing: summary.landing.map((p) => ({ title: labels[p.path] ?? null, ...p })),
      battles: summary.battles.map((b) => ({ name: labels[`battle:${b.slug}`] ?? null, ...b })),
    },
    pageViews: rows.map((r) => ({
      at: localTime(r.created_at, format),
      visitor: r.visitor,
      path: r.path,
      title: labels[r.path] ?? null,
      battle: r.battle ? (labels[`battle:${r.battle}`] ?? r.battle) : null,
      source: r.source,
      referrer: r.referrer,
      campaign: r.utm_campaign,
      country: r.country,
      region: r.region,
      city: r.city,
      device: r.device,
      browser: r.browser,
      os: r.os,
      seconds: r.seconds,
      scroll: r.scroll,
      isBot: r.is_bot,
      botReason: r.bot_reason,
      confirmed: r.confirmed,
    })),
  };

  const filename = `${SITE_NAME.toLowerCase()}-analytics-${range}${includeBots ? "-with-bots" : ""}-${exportedAt.slice(0, 10)}.json`;
  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
