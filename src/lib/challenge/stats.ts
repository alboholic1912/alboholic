/**
 * What this browser remembers about the Challenge: the quiz in progress, so a reload or a detour
 * can resume it, and the name last used on the leaderboard. Kept only in this browser; the
 * leaderboard never relies on it. Browser only.
 */

// The quiz in progress moved to a new key when every quiz was cleared from the database
// (December 2026), so a quiz from before then isn't offered for resuming. The personal record
// that used to be kept here was dropped at the same time: the leaderboard shows how players stand.
const ACTIVE_KEY = "alboholic-challenge-active-2";
const RETIRED_KEYS = ["alboholic-challenge-active", "alboholic-challenge-record"];

// Pages showing the quiz in progress re-read it when it changes: here, or in another tab (the
// browser's storage event).
const listeners = new Set<() => void>();

export function subscribeToActiveQuiz(listener: () => void): () => void {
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

let retiredCleared = false;

function storage(): Storage | null {
  try {
    const local = window.localStorage;
    if (!retiredCleared) {
      retiredCleared = true;
      for (const key of RETIRED_KEYS) local.removeItem(key);
    }
    return local;
  } catch {
    return null;
  }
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
