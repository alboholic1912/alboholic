import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/** The /api/p route, with the database and Next's after() replaced. */

const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<{ error: null }>>(async () => ({
  error: null,
}));
const pending: Promise<unknown>[] = [];

vi.mock("@/lib/supabase/public", () => ({ createPublicClient: () => ({ rpc }) }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => {
    pending.push(task());
  },
}));

const { POST } = await import("@/app/api/p/route");

const ID = "0b6f6a3e-6a4f-4f6e-9a55-3b2c1d0e9f11";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

async function post(body: object, { ua = IPHONE, ip = "1.1.1.1" }: { ua?: string; ip?: string } = {}) {
  const response = await POST(
    new NextRequest("https://alboholic.test/api/p", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "user-agent": ua, "x-real-ip": ip, "content-type": "text/plain" },
    }),
  );
  await Promise.all(pending.splice(0));
  return response;
}

const view = { t: "v", id: ID, path: "/stories/test", ref: "https://www.facebook.com/", touch: true };

describe("/api/p", () => {
  const env = process.env.ANALYTICS_IN_DEV;
  beforeAll(() => {
    process.env.ANALYTICS_IN_DEV = "1";
  });
  afterAll(() => {
    process.env.ANALYTICS_IN_DEV = env;
  });
  beforeEach(() => {
    rpc.mockClear();
  });

  it("records a phone on a home network as not a bot, still to be confirmed", async () => {
    expect((await post(view)).status).toBe(204);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith(
      "analytics_record_view",
      expect.objectContaining({ p_id: ID, p_is_bot: false, p_bot_reason: null, p_source: "Facebook" }),
    );
  });

  it("keeps a crawler's view, marked as a bot by its user agent", async () => {
    await post(view, { ua: "facebookexternalhit/1.1" });
    expect(rpc).toHaveBeenCalledWith(
      "analytics_record_view",
      expect.objectContaining({ p_is_bot: true, p_bot_reason: "ua" }),
    );
  });

  it("marks a view with no user agent as a bot", async () => {
    await post(view, { ua: "" });
    expect(rpc).toHaveBeenCalledWith(
      "analytics_record_view",
      expect.objectContaining({ p_is_bot: true, p_bot_reason: "ua" }),
    );
  });

  it("marks a phone user agent from Meta's network as a data-centre bot", async () => {
    await post(view, { ip: "31.13.24.1" });
    expect(rpc).toHaveBeenCalledWith(
      "analytics_record_view",
      expect.objectContaining({ p_is_bot: true, p_bot_reason: "datacenter" }),
    );
  });

  it("passes the page's confirmation on to the view", async () => {
    expect((await post({ t: "c", id: ID })).status).toBe(204);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("analytics_confirm_view", { p_id: ID });
  });

  it("carries the confirmation on pings, so a lost one is made up for", async () => {
    await post({ t: "p", id: ID, s: 1, d: 40, c: true });
    expect(rpc).toHaveBeenCalledWith("analytics_record_ping", {
      p_id: ID,
      p_seconds: 1,
      p_scroll: 40,
      p_confirmed: true,
    });

    rpc.mockClear();
    await post({ t: "p", id: ID, s: 0, d: 40 });
    expect(rpc).toHaveBeenCalledWith("analytics_record_ping", expect.objectContaining({ p_confirmed: false }));
  });

  it("ignores a confirmation for a made-up id", async () => {
    await post({ t: "c", id: "not-a-uuid" });
    expect(rpc).not.toHaveBeenCalled();
  });
});
