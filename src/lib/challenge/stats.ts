/**
 * What this browser remembers about its own quizzes: the quiz in progress, so a reload or a
 * detour can resume it, a personal record (quizzes played, best score, streak) and the name last
 * used on the leaderboard. Kept only in this browser; the leaderboard never relies on it.
 * Browser only.
 */

import type { ChallengeMode } from "./types";
import type { QuizResults } from "./quiz";

const ACTIVE_KEY = "alboholic-challenge-active";
const RECORD_KEY = "alboholic-challenge-record";
const RECENT_LIMIT = 10;

export interface PlayedQuiz {
  session: string;
  mode: ChallengeMode;
  score: number;
  correct: number;
  total: number;
  finishedAt: string;
}

export interface PersonalRecord {
  played: number;
  best: number;
  correct: number;
  questions: number;
  /** Days in a row with a finished quiz, counted in the visitor's own time zone. */
  streak: number;
  /** The last day (YYYY-MM-DD, local) a quiz was finished. */
  lastDay: string | null;
  recent: PlayedQuiz[];
}

const EMPTY: PersonalRecord = { played: 0, best: 0, correct: 0, questions: 0, streak: 0, lastDay: null, recent: [] };

// Pages showing the record or the quiz in progress re-read them when they change: here, or in
// another tab (the browser's storage event).
const listeners = new Set<() => void>();

export function subscribeToRecord(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function changed() {
  for (const listener of listeners) listener();
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dayBefore(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return localDay(new Date(y, m - 1, d - 1));
}

/** The record as stored, unparsed: a stable value for useSyncExternalStore. */
export function readRecordText(): string {
  try {
    return storage()?.getItem(RECORD_KEY) ?? "";
  } catch {
    return "";
  }
}

export function readRecord(text: string = readRecordText()): PersonalRecord {
  try {
    const saved = JSON.parse(text || "null") as Partial<PersonalRecord> | null;
    if (!saved || typeof saved !== "object") return EMPTY;
    const record = { ...EMPTY, ...saved, recent: Array.isArray(saved.recent) ? saved.recent : [] };
    // A streak only counts while it is still alive: a quiz today or yesterday.
    const today = localDay(new Date());
    if (record.lastDay !== today && record.lastDay !== dayBefore(today)) record.streak = 0;
    return record;
  } catch {
    return EMPTY;
  }
}

/** Adds a finished quiz to the record, once. */
export function recordResult(results: QuizResults): PersonalRecord {
  const record = readRecord();
  if (record.recent.some((quiz) => quiz.session === results.session)) return record;

  const today = localDay(new Date());
  const streak = record.lastDay === today ? Math.max(record.streak, 1) : record.lastDay === dayBefore(today) ? record.streak + 1 : 1;

  const next: PersonalRecord = {
    played: record.played + 1,
    best: Math.max(record.best, results.score),
    correct: record.correct + results.correct_count,
    questions: record.questions + results.total,
    streak,
    lastDay: today,
    recent: [
      {
        session: results.session,
        mode: results.mode,
        score: results.score,
        correct: results.correct_count,
        total: results.total,
        finishedAt: results.finished_at,
      },
      ...record.recent,
    ].slice(0, RECENT_LIMIT),
  };

  try {
    storage()?.setItem(RECORD_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the record just isn't kept.
  }
  changed();
  return next;
}

/** The quiz this browser is in the middle of, if any. */
export function readActiveQuiz(): string | null {
  try {
    const value = storage()?.getItem(ACTIVE_KEY) ?? null;
    return value && /^[0-9a-f-]{36}$/i.test(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveActiveQuiz(session: string): void {
  try {
    storage()?.setItem(ACTIVE_KEY, session);
  } catch {
    // Resuming after a reload just won't be offered.
  }
  changed();
}

export function clearActiveQuiz(): void {
  try {
    storage()?.removeItem(ACTIVE_KEY);
  } catch {
    // Nothing to clear.
  }
  changed();
}

const NAME_KEY = "alboholic-challenge-name";

/** The name this browser last put on the leaderboard, to offer again. */
export function readSavedName(): string {
  try {
    return storage()?.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveName(name: string): void {
  try {
    storage()?.setItem(NAME_KEY, name);
  } catch {
    // The name just won't be offered next time.
  }
}
