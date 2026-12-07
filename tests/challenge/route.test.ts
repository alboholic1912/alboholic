import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/** The /api/challenge route, with the database replaced. */

type RpcResult = { data: unknown; error: { message: string } | null };
const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<RpcResult>>(async () => ({
  data: { state: "question" },
  error: null,
}));

vi.mock("@/lib/supabase/public", () => ({ createPublicClient: () => ({ rpc }) }));

const { POST } = await import("@/app/api/challenge/route");

const VISITOR = "0b6f6a3e-6a4f-4f6e-9a55-3b2c1d0e9f11";
const SESSION = "5d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

async function post(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new NextRequest("https://alboholic.test/api/challenge", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "content-type": "application/json", "x-real-ip": "1.2.3.4", ...headers },
    }),
  );
}

describe("/api/challenge", () => {
  beforeEach(() => {
    rpc.mockClear();
  });

  it("starts a quiz with the visitor's address for the flood limit", async () => {
    const response = await post({ action: "start", visitor: VISITOR });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ state: "question" });
    expect(rpc).toHaveBeenCalledWith("challenge_start", { p_visitor: VISITOR, p_ip: "1.2.3.4" });
  });

  it("falls back to the first forwarded address, and to none", async () => {
    await post({ action: "start", visitor: VISITOR }, { "x-real-ip": "", "x-forwarded-for": "5.6.7.8, 10.0.0.1" });
    expect(rpc).toHaveBeenLastCalledWith("challenge_start", { p_visitor: VISITOR, p_ip: "5.6.7.8" });
    await post({ action: "start", visitor: VISITOR }, { "x-real-ip": "" });
    expect(rpc).toHaveBeenLastCalledWith("challenge_start", { p_visitor: VISITOR, p_ip: null });
  });

  it("passes questions, answers and results on", async () => {
    await post({ action: "question", visitor: VISITOR, session: SESSION });
    expect(rpc).toHaveBeenLastCalledWith("challenge_question", { p_session: SESSION, p_visitor: VISITOR });

    await post({ action: "answer", visitor: VISITOR, session: SESSION, position: 3, choice: 2 });
    expect(rpc).toHaveBeenLastCalledWith("challenge_answer", {
      p_session: SESSION,
      p_visitor: VISITOR,
      p_position: 3,
      p_choice: 2,
    });

    await post({ action: "answer", visitor: VISITOR, session: SESSION, position: 4, choice: null });
    expect(rpc).toHaveBeenLastCalledWith("challenge_answer", expect.objectContaining({ p_position: 4, p_choice: null }));

    await post({ action: "results", visitor: VISITOR, session: SESSION });
    expect(rpc).toHaveBeenLastCalledWith("challenge_results", { p_session: SESSION, p_visitor: VISITOR });
  });

  it("passes the front page, the boards and submissions on", async () => {
    await post({ action: "overview", visitor: VISITOR });
    expect(rpc).toHaveBeenLastCalledWith("challenge_overview", { p_visitor: VISITOR });

    await post({ action: "board", visitor: VISITOR, board: "weekly" });
    expect(rpc).toHaveBeenLastCalledWith("challenge_leaderboard", { p_board: "weekly", p_visitor: VISITOR, p_limit: 50 });
    await post({ action: "board", visitor: VISITOR, board: "alltime", limit: 5 });
    expect(rpc).toHaveBeenLastCalledWith("challenge_leaderboard", { p_board: "alltime", p_visitor: VISITOR, p_limit: 5 });

    // The Daily Challenge is gone.
    rpc.mockClear();
    expect((await post({ action: "daily", visitor: VISITOR })).status).toBe(400);
    expect((await post({ action: "board", visitor: VISITOR, board: "daily" })).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();

    await post({ action: "submit", visitor: VISITOR, session: SESSION, name: " Arbën " });
    expect(rpc).toHaveBeenLastCalledWith("challenge_submit", { p_session: SESSION, p_visitor: VISITOR, p_name: " Arbën " });
  });

  it("notes an explore click with an empty reply", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null });
    const response = await post({ action: "explore", visitor: VISITOR, session: SESSION, position: 2 });
    expect(response.status).toBe(204);
    expect(rpc).toHaveBeenCalledWith("challenge_explore", { p_session: SESSION, p_visitor: VISITOR, p_position: 2 });
  });

  it.each([
    ["not JSON", "{oops"],
    ["no visitor", { action: "start" }],
    ["a made-up visitor", { action: "start", visitor: "abc" }],
    ["an unknown action", { action: "cheat", visitor: VISITOR, session: SESSION }],
    ["a submit without a name", { action: "submit", visitor: VISITOR, session: SESSION }],
    ["a name that is not text", { action: "submit", visitor: VISITOR, session: SESSION, name: 42 }],
    ["a name far too long", { action: "submit", visitor: VISITOR, session: SESSION, name: "x".repeat(61) }],
    ["a board that doesn't exist", { action: "board", visitor: VISITOR, board: "monthly" }],
    ["a board limit out of range", { action: "board", visitor: VISITOR, board: "weekly", limit: 500 }],
    ["no session", { action: "question", visitor: VISITOR }],
    ["a choice out of range", { action: "answer", visitor: VISITOR, session: SESSION, position: 1, choice: 4 }],
    ["a choice as text", { action: "answer", visitor: VISITOR, session: SESSION, position: 1, choice: "0" }],
    ["a missing choice", { action: "answer", visitor: VISITOR, session: SESSION, position: 1 }],
    ["a position out of range", { action: "answer", visitor: VISITOR, session: SESSION, position: 11, choice: 0 }],
    ["an oversized body", { action: "start", visitor: VISITOR, pad: "x".repeat(3000) }],
  ])("refuses %s without touching the database", async (_, body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "bad_request" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses a post from another site", async () => {
    const response = await post({ action: "start", visitor: VISITOR }, { origin: "https://elsewhere.example" });
    expect(response.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
    expect((await post({ action: "start", visitor: VISITOR }, { origin: "https://alboholic.test" })).status).toBe(200);
  });

  it.each([
    ["rate_limited", 429],
    ["not_found", 404],
    ["not_served", 409],
    ["not_finished", 409],
    ["no_questions", 503],
    ["name_invalid", 422],
    ["name_reserved", 422],
    ["name_taken", 409],
    ["expired", 410],
    ["removed", 403],
  ])("turns the database's %s into HTTP %i", async (error, status) => {
    rpc.mockResolvedValueOnce({ data: { error }, error: null });
    const response = await post({ action: "start", visitor: VISITOR });
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error });
  });

  it("answers unavailable when the database fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    rpc.mockResolvedValueOnce({ data: null, error: { message: "connection refused" } });
    const response = await post({ action: "start", visitor: VISITOR });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
    log.mockRestore();
  });
});
