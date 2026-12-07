"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChallengeRequestError, fetchOverview, fetchQuestion, fetchResults, startQuiz } from "@/lib/challenge/client";
import type { Overview, QuizResults } from "@/lib/challenge/quiz";
import { clearActiveQuiz, readActiveQuiz, saveActiveQuiz, subscribeToActiveQuiz } from "@/lib/challenge/stats";
import Landing from "./Landing";
import { messageFor } from "./messages";
import Quiz, { type QuestionState } from "./Quiz";
import Results from "./Results";
import styles from "./Challenge.module.css";

/**
 * ALBOHOLIC CHALLENGE at /challenge: the landing page, the quiz and the results, one after the
 * other on the same page. The database runs the quiz (see src/app/api/challenge/route.ts); this
 * only shows it.
 */

type View =
  | { kind: "landing" }
  | { kind: "quiz"; quiz: QuestionState }
  | { kind: "results"; session: string; results: QuizResults | null; failed: boolean };

export default function Challenge() {
  const [view, setView] = useState<View>({ kind: "landing" });
  // Which button is waiting on the database, if any.
  const [starting, setStarting] = useState<"quiz" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  // Kept in this browser, so unknown on the server: the first render shows neither.
  const resumable = useSyncExternalStore(subscribeToActiveQuiz, readActiveQuiz, () => null);

  // Each step starts at the top of the page (not on arrival, so a link to a section lands there).
  const shownKind = useRef(view.kind);
  useEffect(() => {
    if (shownKind.current === view.kind) return;
    shownKind.current = view.kind;
    // "instant", not the default: it also stops a smooth scroll still under way from the last reveal.
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [view.kind]);

  // The front page's numbers, read afresh each time it shows.
  useEffect(() => {
    if (view.kind !== "landing") return;
    let current = true;
    fetchOverview().then(
      (next) => {
        if (current) setOverview(next);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [view.kind]);

  async function start() {
    if (starting) return;
    setStarting("quiz");
    setError(null);
    try {
      const state = await startQuiz();
      if (state.state !== "question") throw new ChallengeRequestError("unavailable");
      saveActiveQuiz(state.session);
      setView({ kind: "quiz", quiz: state });
    } catch (failure) {
      setError(messageFor(failure));
      setView({ kind: "landing" });
    } finally {
      setStarting(null);
    }
  }

  async function resume() {
    if (!resumable || starting) return;
    setStarting("quiz");
    setError(null);
    try {
      const state = await fetchQuestion(resumable);
      if (state.state === "question") setView({ kind: "quiz", quiz: state });
      else await finish(state.session);
    } catch (failure) {
      if (failure instanceof ChallengeRequestError && failure.code === "not_found") {
        clearActiveQuiz();
      }
      setError(messageFor(failure));
    } finally {
      setStarting(null);
    }
  }

  async function finish(session: string) {
    setView({ kind: "results", session, results: null, failed: false });
    try {
      const results = await fetchResults(session);
      if (readActiveQuiz() === session) clearActiveQuiz();
      setView({ kind: "results", session, results, failed: false });
    } catch {
      setView({ kind: "results", session, results: null, failed: true });
    }
  }

  function home() {
    setError(null);
    setView({ kind: "landing" });
  }

  return (
    <div className={styles.root}>
      {view.kind === "landing" && (
        <Landing
          onStart={start}
          onResume={resumable ? resume : undefined}
          overview={overview}
          starting={starting}
          error={error}
        />
      )}
      {view.kind === "quiz" && (
        <Quiz key={view.quiz.session} initial={view.quiz} onFinished={finish} onLeave={home} />
      )}
      {view.kind === "results" && (
        <Results
          results={view.results}
          failed={view.failed}
          onRetry={() => finish(view.session)}
          onPlayAgain={start}
          onHome={home}
          starting={starting !== null}
        />
      )}
    </div>
  );
}
