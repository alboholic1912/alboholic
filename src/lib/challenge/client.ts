/**
 * The browser's side of ALBOHOLIC CHALLENGE: a random code for this browser, and calls to
 * /api/challenge. Browser only.
 */

import {
  isChallengeError,
  type AnswerOutcome,
  type Board,
  type ChallengeError,
  type Leaderboard,
  type Overview,
  type QuizResults,
  type QuizState,
  type SubmitReply,
} from "./quiz";

const VISITOR_KEY = "alboholic-challenge-visitor";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let memoryVisitor: string | null = null;

/**
 * This browser's random code. It isn't a person or an account: it lets a visitor resume a quiz,
 * keeps new quizzes from repeating questions they have just seen, and is gone if they clear their
 * browser data. Kept in memory only if the browser won't store it (some private windows).
 */
export function getVisitorId(): string {
  try {
    const saved = window.localStorage.getItem(VISITOR_KEY);
    if (saved && UUID.test(saved)) return saved;
    const id = crypto.randomUUID();
    window.localStorage.setItem(VISITOR_KEY, id);
    return id;
  } catch {
    memoryVisitor ??= crypto.randomUUID();
    return memoryVisitor;
  }
}

export class ChallengeRequestError extends Error {
  constructor(readonly code: ChallengeError) {
    super(code);
    this.name = "ChallengeRequestError";
  }
}

async function send<T>(message: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/challenge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...message, visitor: getVisitorId() }),
      cache: "no-store",
    });
  } catch {
    throw new ChallengeRequestError("unavailable");
  }

  const data: unknown = await response.json().catch(() => null);
  if (!response.ok || !data || typeof data !== "object" || "error" in data) {
    const code = data && typeof data === "object" && "error" in data ? data.error : null;
    throw new ChallengeRequestError(isChallengeError(code) ? code : "unavailable");
  }
  return data as T;
}

/** Starts a quiz and returns its first question. */
export function startQuiz(): Promise<QuizState> {
  return send({ action: "start" });
}

/** The quiz's current question, or its finished state. */
export function fetchQuestion(session: string): Promise<QuizState> {
  return send({ action: "question", session });
}

/** Answers the question on screen with the index of the button pressed, or null when time ran out. */
export function submitAnswer(session: string, position: number, choice: number | null): Promise<AnswerOutcome> {
  return send({ action: "answer", session, position, choice });
}

export function fetchResults(session: string): Promise<QuizResults> {
  return send({ action: "results", session });
}

/**
 * Starts today's Daily Challenge, or picks up this browser's: its next question, or its finished
 * state once it has been played.
 */
export function startDaily(): Promise<QuizState> {
  return send({ action: "daily" });
}

/** Today's Daily Challenge and this browser's go at it, for the Challenge's front page. */
export function fetchOverview(): Promise<Overview> {
  return send({ action: "overview" });
}

export function fetchLeaderboard(board: Board, limit?: number): Promise<Leaderboard> {
  return send({ action: "board", board, limit });
}

/** Puts a finished quiz on the leaderboard under a name. The score is the database's own. */
export function submitScore(session: string, name: string): Promise<SubmitReply> {
  return send({ action: "submit", session, name });
}

/** Notes a click on "Explore the full story". Sent even as the page changes; failures are ignored. */
export function markExplored(session: string, position: number): void {
  try {
    void fetch("/api/challenge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "explore", session, position, visitor: getVisitorId() }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Nothing to do: it's only a count.
  }
}
