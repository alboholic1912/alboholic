/**
 * ALBOHOLIC CHALLENGE: the rows in supabase/challenge.sql and the fixed lists they use.
 * The lists must match the database's check constraints.
 */

export const DIFFICULTIES = ["easy", "medium", "hard", "master"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
  master: "Master",
};

/**
 * Historical periods, in order. Internal only: the Studio filters by them and the quiz uses
 * them to stay varied, but visitors never pick one.
 */
export const CHALLENGE_PERIODS = [
  "ancient",
  "medieval",
  "ottoman",
  "renaissance",
  "independence",
  "wwi",
  "interwar",
  "wwii",
  "communist",
  "kosovo",
  "modern",
  "culture",
] as const;
export type ChallengePeriod = (typeof CHALLENGE_PERIODS)[number];

export const PERIOD_LABELS: Record<ChallengePeriod, string> = {
  ancient: "Ancient Illyria",
  medieval: "Medieval Albania",
  ottoman: "Ottoman period",
  renaissance: "National Renaissance & League of Prizren",
  independence: "Independence",
  wwi: "World War I",
  interwar: "Interwar Albania",
  wwii: "World War II",
  communist: "Communist period",
  kosovo: "Kosovo",
  modern: "Modern Albania & Kosovo",
  culture: "Language & traditions",
};

/** What a question tests. Internal only, like the periods. */
export const CHALLENGE_CATEGORIES = [
  "date",
  "person",
  "place",
  "event",
  "military",
  "politics",
  "culture",
  "consequence",
] as const;
export type ChallengeCategory = (typeof CHALLENGE_CATEGORIES)[number];

export const ANSWER_LETTERS = ["a", "b", "c", "d"] as const;
export type AnswerLetter = (typeof ANSWER_LETTERS)[number];

export type QuestionStatus = "review" | "approved" | "rejected";
export type QuestionOrigin = "generated" | "manual";
export type QuestionSourceType = "story" | "person" | "battle";

/** A row of challenge_questions. Never sent to a visitor's browser as it is. */
export interface QuestionRow {
  id: string;
  question: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_answer: AnswerLetter;
  explanation: string;
  difficulty: Difficulty;
  historical_period: ChallengePeriod;
  category: ChallengeCategory;
  /** The subject shared across pages about the same thing, e.g. "skanderbeg". */
  topic: string;
  /** The one fact the question tests, e.g. "skanderbeg:torvioll-year". */
  fact_key: string;
  story_id: string | null;
  person_id: string | null;
  battle_id: string | null;
  /** Worked out by the database from whichever of the three ids is set. */
  source_type: QuestionSourceType | null;
  source_id: string | null;
  status: QuestionStatus;
  is_active: boolean;
  origin: QuestionOrigin;
  created_at: string;
  updated_at: string;
}

export type ChallengeMode = "standard" | "daily";

/** A row of challenge_sessions: one quiz played by one visitor. */
export interface SessionRow {
  id: string;
  mode: ChallengeMode;
  /** The Daily Challenge's date (YYYY-MM-DD); null for an ordinary quiz. */
  day: string | null;
  visitor_id: string;
  ip_hash: string | null;
  status: "active" | "finished";
  started_at: string;
  finished_at: string | null;
  score: number;
  correct_count: number;
  answered_count: number;
  /** Questions in the quiz: 10, fewer only if the bank runs short. */
  question_count: number;
  duration_ms: number | null;
  display_name: string | null;
  submitted_at: string | null;
}

/** A row of challenge_session_questions: one question within a quiz. */
export interface SessionQuestionRow {
  session_id: string;
  position: number;
  question_id: string;
  /** The order the answers were shown in, e.g. "cadb": the first button was option_c. */
  option_order: string;
  served_at: string | null;
  answered_at: string | null;
  /** Null if time ran out. */
  chosen_answer: AnswerLetter | null;
  is_correct: boolean | null;
  points: number;
  explored_at: string | null;
}
