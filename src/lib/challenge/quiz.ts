/**
 * ALBOHOLIC CHALLENGE: the quiz's rules and what /api/challenge sends back. The rules are
 * enforced by the database ("Playing a quiz" in supabase/challenge.sql); these copies are only
 * for showing them, and must match.
 */

import type { ChallengeMode, Difficulty, QuestionSourceType } from "./types";

export const QUIZ_LENGTH = 10;

/** How many questions of each difficulty a quiz has, easiest first. */
export const QUIZ_MIX: Record<Difficulty, number> = { easy: 3, medium: 3, hard: 2, master: 2 };

/** Time to answer each question. A few seconds' grace covers a slow connection. */
export const QUESTION_TIME_LIMIT_MS = 25_000;

/** Points for a right answer. */
export const DIFFICULTY_POINTS: Record<Difficulty, number> = {
  easy: 100,
  medium: 150,
  hard: 200,
  master: 300,
};

/** A right answer earns up to this share more, shrinking to nothing as the time runs out. */
export const MAX_TIME_BONUS = 0.2;

/** The Story, Person or Battle a question was written from. */
export interface SourceLink {
  type: QuestionSourceType;
  slug: string;
  title: string;
  /** The page's picture, if it has one; otherwise its tone colours the empty frame. */
  image: string | null;
  tone: "crimson" | "amber" | "stone" | "slate";
  /** Whether the picture was made with AI, which is noted on it. */
  ai_image: boolean;
}

export const SOURCE_TYPE_LABELS: Record<QuestionSourceType, string> = {
  story: "Story",
  person: "Person",
  battle: "Battle",
};

export function sourceHref(source: Pick<SourceLink, "type" | "slug">): string {
  switch (source.type) {
    case "story":
      return `/stories/${source.slug}`;
    case "person":
      return `/people/${source.slug}`;
    case "battle":
      return `/battles?battle=${encodeURIComponent(source.slug)}`;
  }
}

/** Where a quiz stands. Sent with every reply. */
export interface QuizProgress {
  session: string;
  mode: ChallengeMode;
  /** The Daily Challenge's date (YYYY-MM-DD); null for an ordinary quiz. */
  day: string | null;
  /** Questions in the quiz: 10, fewer only if the bank runs short. */
  total: number;
  answered: number;
  score: number;
  correct_count: number;
}

/** A question as the visitor sees it. The right answer is not included. */
export interface QuizQuestion {
  text: string;
  difficulty: Difficulty;
  /** The four answers, in this visitor's order. Answers are sent back by their index here. */
  options: string[];
  /** Points for a right answer, before the time bonus. */
  points: number;
  time_limit_ms: number;
  /** Time left on the clock, which started when the question was first sent. */
  remaining_ms: number;
}

export type QuizState =
  | (QuizProgress & { state: "question"; position: number; question: QuizQuestion })
  | (QuizProgress & { state: "finished" });

/** The reply to an answer. */
export interface AnswerOutcome extends QuizProgress {
  /** True once the last question is answered. */
  finished: boolean;
  position: number;
  is_correct: boolean;
  /** No answer: the time ran out, or the answer came too late. */
  timed_out: boolean;
  chosen_index: number | null;
  correct_index: number;
  points: number;
  explanation: string;
  /** Null if the question has no page, or its page has been unpublished. */
  source: SourceLink | null;
}

export interface DifficultyResult {
  difficulty: Difficulty;
  total: number;
  correct: number;
  points: number;
}

export interface ResultQuestion {
  position: number;
  difficulty: Difficulty;
  question: string;
  options: string[];
  chosen_index: number | null;
  correct_index: number;
  is_correct: boolean;
  timed_out: boolean;
  points: number;
  explanation: string;
  source: SourceLink | null;
}

/** A finished quiz in full. */
export interface QuizResults extends QuizProgress {
  /** Right answers as a whole percentage of the questions. */
  accuracy: number;
  /** From the first question appearing to the last answer. */
  duration_ms: number;
  started_at: string;
  finished_at: string;
  /** Whether the result has been put on the leaderboard, and under what name. */
  submitted: boolean;
  display_name: string | null;
  /** Whether it can still be put on the leaderboard: not yet, and within a day of finishing. */
  can_submit: boolean;
  /** Where the visitor stands on the boards, once the result is on them. */
  placement: Placement | null;
  /** When the next Daily Challenge begins. */
  next_day: string;
  /** The most the quiz could have scored: every answer right, at once. */
  max_score: number;
  by_difficulty: DifficultyResult[];
  questions: ResultQuestion[];
}

/**
 * The leaderboards ("Daily Challenge and leaderboards" in supabase/challenge.sql). Each lists every
 * browser once, with its best result there, ranked by score and then by time.
 */
export const BOARDS = ["daily", "weekly", "alltime"] as const;
export type Board = (typeof BOARDS)[number];

export const BOARD_LABELS: Record<Board, string> = {
  daily: "Today's challenge",
  weekly: "This week",
  alltime: "All time",
};

export function isBoard(value: unknown): value is Board {
  return typeof value === "string" && (BOARDS as readonly string[]).includes(value);
}

/** Leaderboard names: letters (accents included), digits, spaces and . _ ' -. */
export const NAME_MIN = 2;
export const NAME_MAX = 20;

export interface BoardEntry {
  rank: number;
  name: string;
  score: number;
  correct: number;
  total: number;
  duration_ms: number;
  finished_at: string;
  /** The visitor's own entry. */
  is_me: boolean;
}

export interface Leaderboard {
  board: Board;
  /** Today's date (YYYY-MM-DD, Albanian time) for the daily board. */
  day: string | null;
  /** When the week began, for the weekly board. */
  since: string | null;
  /** How many browsers are on the board. */
  players: number;
  entries: BoardEntry[];
  /** The visitor's own entry, if they are on the board, even below the top. */
  me: BoardEntry | null;
}

/** The visitor's rank on each board a result counts for (by their best result there), or null. */
export interface Placement {
  daily: number | null;
  weekly: number | null;
  alltime: number | null;
}

export interface SubmitReply {
  session: string;
  submitted: true;
  display_name: string;
  placement: Placement;
}

/** The visitor's own go at today's Daily Challenge. */
export interface DailyAttempt {
  session: string;
  status: "playing" | "finished";
  answered: number;
  total: number;
  score: number;
  correct_count: number;
  submitted: boolean;
}

/** What the Challenge's front page shows from the database. */
export interface Overview {
  daily: {
    /** Today, YYYY-MM-DD, Albanian time. */
    day: string;
    /** When the next Daily Challenge begins: midnight in Tirana. */
    next_day: string;
    /** Questions in today's challenge, once someone has opened it. */
    total: number | null;
    /** How many have finished it. */
    players: number;
    mine: DailyAttempt | null;
  };
  /** Quizzes finished on the site, all time. */
  quizzes_played: number;
}

/**
 * Why a request failed. unavailable means the database couldn't be reached; the rest come from
 * the database itself.
 */
export const CHALLENGE_ERRORS = [
  "bad_request",
  "not_found",
  "not_served",
  "not_finished",
  "rate_limited",
  "no_questions",
  "name_invalid",
  "name_reserved",
  "name_taken",
  "expired",
  "removed",
  "unavailable",
] as const;
export type ChallengeError = (typeof CHALLENGE_ERRORS)[number];

export function isChallengeError(value: unknown): value is ChallengeError {
  return typeof value === "string" && (CHALLENGE_ERRORS as readonly string[]).includes(value);
}
