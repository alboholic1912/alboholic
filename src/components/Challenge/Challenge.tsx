"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChallengeRequestError, fetchOverview, fetchQuestion, fetchResults, startDaily, startQuiz } from "@/lib/challenge/client";
import type { Overview, QuizResults } from "@/lib/challenge/quiz";
import {
  clearActiveQuiz,
  readActiveQuiz,
  readRecord,
  readRecordText,
  recordResult,
  saveActiveQuiz,
  subscribeToRecord,
} from "@/lib/challenge/stats";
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
  | { kind: "results"; session: string; results: QuizResults | null; failed: boolean; newBest: boolean };

export default function Challenge() {
  const [view, setView] = useState<View>({ kind: "landing" });
  // Which button is waiting on the database, if any.
  const [starting, setStarting] = useState<"quiz" | "daily" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dailyError, setDailyError] = useState<string | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [overviewFailed, setOverviewFailed] = useState(false);
  const [overviewRequest, setOverviewRequest] = useState(0);
  // Kept in this browser, so unknown on the server: the first render shows neither.
  const resumable = useSyncExternalStore(subscribeToRecord, readActiveQuiz, () => null);
  const recordText = useSyncExternalStore(subscribeToRecord, readRecordText, () => null);
  const record = useMemo(() => (recordText === null ? null : readRecord(recordText)), [recordText]);

  // Each step starts at the top of the page. Not on arrival, so a link to /challenge#daily lands there.
  const shownKind = useRef(view.kind);
  useEffect(() => {
    if (shownKind.current === view.kind) return;
    shownKind.current = view.kind;
    // "instant", not the default: it also stops a smooth scroll still under way from the last reveal.
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [view.kind]);

  // Today's Daily Challenge, read afresh each time the front page shows.
  useEffect(() => {
    if (view.kind !== "landing") return;
    let current = true;
    fetchOverview().then(
      (next) => {
        if (!current) return;
        setOverview(next);
        setOverviewFailed(false);
      },
      () => {
        if (current) setOverviewFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [view.kind, overviewRequest]);

  async function start() {
    if (starting) return;
    setStarting("quiz");
    setError(null);
    setDailyError(null);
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

  // Today's Daily Challenge: a new one, the one under way, or the result if it is done. It is not
  // kept as "your quiz in progress": the Daily Challenge card already offers to carry on.
  async function playDaily() {
    if (starting) return;
    setStarting("daily");
    setError(null);
    setDailyError(null);
    try {
      const state = await startDaily();
      if (state.state === "question") setView({ kind: "quiz", quiz: state });
      else await finish(state.session);
    } catch (failure) {
      setDailyError(messageFor(failure));
      setView({ kind: "landing" });
    } finally {
      setStarting(null);
    }
  }

  async function resume() {
    if (!resumable || starting) return;
    setStarting("quiz");
    setError(null);
    setDailyError(null);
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
    setView({ kind: "results", session, results: null, failed: false, newBest: false });
    try {
      const results = await fetchResults(session);
      const previousBest = readRecord().best;
      const updated = recordResult(results);
      if (readActiveQuiz() === session) clearActiveQuiz();
      setView({
        kind: "results",
        session,
        results,
        failed: false,
        newBest: updated.played > 1 && results.score > previousBest,
      });
    } catch {
      setView({ kind: "results", session, results: null, failed: true, newBest: false });
    }
  }

  function home() {
    setError(null);
    setDailyError(null);
    setView({ kind: "landing" });
  }

  return (
    <div className={styles.root}>
      {view.kind === "landing" && (
        <Landing
          onStart={start}
          onResume={resumable ? resume : undefined}
          onPlayDaily={playDaily}
          onSeeResult={finish}
          onNewDay={() => setOverviewRequest((count) => count + 1)}
          overview={overview}
          overviewFailed={overviewFailed}
          starting={starting}
          error={error}
          dailyError={dailyError}
          record={record}
        />
      )}
      {view.kind === "quiz" && (
        <Quiz key={view.quiz.session} initial={view.quiz} onFinished={finish} onLeave={home} />
      )}
      {view.kind === "results" && (
        <Results
          results={view.results}
          failed={view.failed}
          newBest={view.newBest}
          record={record}
          onRetry={() => finish(view.session)}
          onPlayAgain={start}
          onHome={home}
          starting={starting !== null}
        />
      )}
    </div>
  );
}
