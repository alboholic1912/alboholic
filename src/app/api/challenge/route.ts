import type { NextRequest } from "next/server";
import { createPublicClient } from "@/lib/supabase/public";
import { isBoard, isChallengeError, type Board, type ChallengeError } from "@/lib/challenge/quiz";

/**
 * ALBOHOLIC CHALLENGE's only way to the database, used by src/lib/challenge/client.ts. Every
 * decision (the questions, the answer order, right or wrong, the time, the points, the Daily
 * Challenge and the leaderboards) is made by the database functions in supabase/challenge.sql.
 * This route checks the message's shape, adds
 * the visitor's address for the flood limit, and passes the reply on. Never cached.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY = 2_000;

type Message =
  | { action: "start" | "daily" | "overview"; visitor: string }
  | { action: "board"; visitor: string; board: Board; limit: number }
  | { action: "submit"; visitor: string; session: string; name: string }
  | { action: "question" | "results"; visitor: string; session: string }
  | { action: "answer"; visitor: string; session: string; position: number; choice: number | null }
  | { action: "explore"; visitor: string; session: string; position: number };

const STATUS: Record<ChallengeError, number> = {
  bad_request: 400,
  not_found: 404,
  not_served: 409,
  not_finished: 409,
  rate_limited: 429,
  no_questions: 503,
  name_invalid: 422,
  name_reserved: 422,
  name_taken: 409,
  expired: 410,
  removed: 403,
  unavailable: 503,
};

function reply(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function fail(error: ChallengeError): Response {
  return reply({ error }, STATUS[error]);
}

const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
const isInt = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

function parseMessage(value: unknown): Message | null {
  if (!value || typeof value !== "object") return null;
  const m = value as Record<string, unknown>;
  if (!isUuid(m.visitor)) return null;
  const visitor = m.visitor;

  switch (m.action) {
    case "start":
    case "daily":
    case "overview":
      return { action: m.action, visitor };
    case "board": {
      if (!isBoard(m.board)) return null;
      if (m.limit !== undefined && !isInt(m.limit, 1, 100)) return null;
      return { action: "board", visitor, board: m.board, limit: m.limit ?? 50 };
    }
  }
  if (!isUuid(m.session)) return null;
  const session = m.session;

  switch (m.action) {
    case "question":
    case "results":
      return { action: m.action, visitor, session };
    case "answer":
      if (!isInt(m.position, 1, 10) || !(m.choice === null || isInt(m.choice, 0, 3))) return null;
      return { action: "answer", visitor, session, position: m.position, choice: m.choice };
    case "explore":
      if (!isInt(m.position, 1, 10)) return null;
      return { action: "explore", visitor, session, position: m.position };
    case "submit":
      // The name's rules are the database's; this only keeps out what can't be a name.
      if (typeof m.name !== "string" || m.name.length > 60) return null;
      return { action: "submit", visitor, session, name: m.name };
    default:
      return null;
  }
}

function parseBody(text: string): Message | null {
  if (text.length > MAX_BODY) return null;
  try {
    return parseMessage(JSON.parse(text));
  } catch {
    return null;
  }
}

function clientIp(request: NextRequest): string | null {
  return (
    request.headers.get("x-real-ip")?.trim() || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null
  );
}

/** Only the site's own pages call this; a post from another site is refused. */
function fromOtherSite(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host !== request.nextUrl.host;
  } catch {
    return true;
  }
}

export async function POST(request: NextRequest) {
  if (fromOtherSite(request)) return fail("bad_request");

  const message = parseBody(await request.text());
  if (!message) return fail("bad_request");

  const supabase = createPublicClient();
  const { data, error } = await (() => {
    switch (message.action) {
      case "start":
        return supabase.rpc("challenge_start", { p_visitor: message.visitor, p_ip: clientIp(request) });
      case "daily":
        return supabase.rpc("challenge_daily_start", { p_visitor: message.visitor, p_ip: clientIp(request) });
      case "overview":
        return supabase.rpc("challenge_overview", { p_visitor: message.visitor });
      case "board":
        return supabase.rpc("challenge_leaderboard", {
          p_board: message.board,
          p_visitor: message.visitor,
          p_limit: message.limit,
        });
      case "submit":
        return supabase.rpc("challenge_submit", {
          p_session: message.session,
          p_visitor: message.visitor,
          p_name: message.name,
        });
      case "question":
        return supabase.rpc("challenge_question", { p_session: message.session, p_visitor: message.visitor });
      case "answer":
        return supabase.rpc("challenge_answer", {
          p_session: message.session,
          p_visitor: message.visitor,
          p_position: message.position,
          p_choice: message.choice,
        });
      case "results":
        return supabase.rpc("challenge_results", { p_session: message.session, p_visitor: message.visitor });
      case "explore":
        return supabase.rpc("challenge_explore", {
          p_session: message.session,
          p_visitor: message.visitor,
          p_position: message.position,
        });
    }
  })();

  if (error) {
    console.error(`[challenge] ${message.action} failed:`, error.message);
    return fail("unavailable");
  }
  if (message.action === "explore") return new Response(null, { status: 204 });

  if (!data || typeof data !== "object") return fail("unavailable");
  if ("error" in data) return fail(isChallengeError(data.error) ? data.error : "unavailable");
  return reply(data);
}
