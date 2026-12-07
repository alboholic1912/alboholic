"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { ArrowIcon, BackIcon } from "@/components/BattleMap/icons";
import { fetchQuestion, markExplored, submitAnswer } from "@/lib/challenge/client";
import type { AnswerOutcome, QuizState } from "@/lib/challenge/quiz";
import DifficultyBadge from "./Difficulty";
import { messageFor } from "./messages";
import SourceCard from "./SourceCard";
import styles from "./Quiz.module.css";

export type QuestionState = Extract<QuizState, { state: "question" }>;

/** How each question went, for the progress bar. "done" is an earlier question of a resumed quiz. */
type Mark = "right" | "wrong" | "missed" | "done";

const LETTERS = ["A", "B", "C", "D"];

/**
 * One quiz, a question at a time. The clock is the database's: it started when the question was
 * sent, so this only counts down the time it said was left, and when it runs out sends "no
 * answer". Answering locks the buttons, then the reply shows which was right, the points, the
 * explanation and the page it came from.
 */
export default function Quiz({
  initial,
  onFinished,
  onLeave,
}: {
  initial: QuestionState;
  onFinished: (session: string) => void;
  onLeave: () => void;
}) {
  const [quiz, setQuiz] = useState(initial);
  const [deadline, setDeadline] = useState(() => performance.now() + initial.question.remaining_ms);
  // undefined: not answered yet; null: no answer (time ran out); 0-3: the button pressed.
  const [choice, setChoice] = useState<number | null | undefined>(undefined);
  const [outcome, setOutcome] = useState<AnswerOutcome | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<{ message: string; retry: () => void } | null>(null);
  const [marks, setMarks] = useState<(Mark | undefined)[]>(() =>
    Array.from({ length: initial.total }, (_, index) => (index < initial.position - 1 ? "done" : undefined)),
  );
  const [announcement, setAnnouncement] = useState("");

  const questionRef = useRef<HTMLHeadingElement>(null);
  const revealRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  const { session, position, question } = quiz;
  const answered = choice !== undefined;

  // A new question: read it out and keep the page at the top of the card.
  useEffect(() => {
    questionRef.current?.focus({ preventScroll: true });
  }, [position]);

  // The outcome: bring the explanation into view and put the Next button under the keyboard.
  // At once, not smoothly: a smooth scroll still waiting to run could carry the next step down the page.
  useEffect(() => {
    if (!outcome) return;
    revealRef.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
    nextRef.current?.focus({ preventScroll: true });
  }, [outcome]);

  const answer = useCallback(
    async (picked: number | null) => {
      setChoice(picked);
      setPending(true);
      setFailure(null);
      try {
        const result = await submitAnswer(session, position, picked);
        setOutcome(result);
        setMarks((current) => {
          const next = [...current];
          next[position - 1] = result.is_correct ? "right" : result.timed_out ? "missed" : "wrong";
          return next;
        });
        const right = question.options[result.correct_index];
        setAnnouncement(
          result.is_correct
            ? `Correct. ${result.points} points.`
            : `${result.timed_out ? "Time's up." : "Not quite."} The answer is ${right}.`,
        );
      } catch (error) {
        setFailure({ message: messageFor(error), retry: () => void answer(picked) });
      } finally {
        setPending(false);
      }
    },
    [session, position, question.options],
  );

  const expire = useCallback(() => {
    if (choice === undefined) void answer(null);
  }, [choice, answer]);

  async function next() {
    if (!outcome || pending) return;
    if (outcome.finished) {
      onFinished(session);
      return;
    }
    setPending(true);
    setFailure(null);
    try {
      const state = await fetchQuestion(session);
      if (state.state === "finished") {
        onFinished(session);
        return;
      }
      setQuiz(state);
      setDeadline(performance.now() + state.question.remaining_ms);
      setChoice(undefined);
      setOutcome(null);
      setAnnouncement("");
      window.scrollTo({ top: 0, behavior: "instant" });
    } catch (error) {
      setFailure({ message: messageFor(error), retry: () => void next() });
    } finally {
      setPending(false);
    }
  }

  // Keys 1-4 or A-D answer; the right arrow moves on once the outcome is shown (Enter presses
  // the Next button, which has the focus by then).
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || (event.key.length > 1 && event.key !== "ArrowRight")) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, select, [contenteditable]")) return;
    if (!answered) {
      const key = event.key.toLowerCase();
      const index = "1234".includes(key) ? "1234".indexOf(key) : "abcd".indexOf(key);
      if (index >= 0 && index < question.options.length) {
        event.preventDefault();
        void answer(index);
      }
    } else if (outcome && event.key === "ArrowRight") {
      event.preventDefault();
      void next();
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  function optionState(index: number): string | undefined {
    if (outcome) {
      if (index === outcome.correct_index) return "right";
      if (index === outcome.chosen_index) return "wrong";
      return "dim";
    }
    if (answered) return index === choice ? "chosen" : "dim";
    return undefined;
  }

  const score = outcome?.score ?? quiz.score;
  const bonus = outcome?.is_correct ? outcome.points - question.points : 0;

  return (
    <section className={styles.stage} aria-label="Alboholic Challenge quiz">
      <div className={`container ${styles.inner}`}>
        <div className={styles.topbar}>
          <button type="button" className={styles.leave} onClick={onLeave}>
            <BackIcon size={18} />
            <span>Challenge home</span>
          </button>
          <p className={styles.score}>
            <span className={styles.scoreValue}>{score.toLocaleString("en")}</span> pts
          </p>
        </div>

        <div className={styles.progressRow}>
          <p className={styles.count}>
            {quiz.mode === "daily" && <span className={styles.daily}>Daily Challenge · </span>}
            Question <strong>{position}</strong>
            <span aria-hidden="true"> / </span>
            <span className="visually-hidden"> of </span>
            {quiz.total}
          </p>
          <ol className={styles.progress} aria-hidden="true">
            {marks.map((mark, index) => (
              <li key={index} data-mark={mark} data-current={index === position - 1 || undefined} />
            ))}
          </ol>
        </div>

        <article key={position} className={styles.card}>
          <div className={styles.meta}>
            <DifficultyBadge difficulty={question.difficulty} points={question.points} />
            <Timer
              deadline={deadline}
              limit={question.time_limit_ms}
              running={!answered}
              onExpire={expire}
            />
          </div>

          <h1 ref={questionRef} tabIndex={-1} className={styles.question}>
            {question.text}
          </h1>

          <div className={styles.options} role="group" aria-label="Answers">
            {question.options.map((option, index) => {
              const state = optionState(index);
              return (
                <button
                  key={index}
                  type="button"
                  className={styles.option}
                  data-state={state}
                  disabled={answered}
                  aria-pressed={choice === index}
                  onClick={() => void answer(index)}
                >
                  <span className={styles.letter} aria-hidden="true">
                    {state === "right" ? <CheckIcon /> : state === "wrong" ? <CrossIcon /> : LETTERS[index]}
                  </span>
                  <span className={styles.optionText}>{option}</span>
                  {state === "right" && <span className="visually-hidden"> (right answer)</span>}
                  {state === "wrong" && <span className="visually-hidden"> (your answer, wrong)</span>}
                </button>
              );
            })}
          </div>

          <p className="visually-hidden" aria-live="polite">
            {announcement}
          </p>

          {failure && (
            <div className={styles.failure} role="alert">
              <p>{failure.message}</p>
              <button type="button" onClick={failure.retry} disabled={pending}>
                Try again
              </button>
            </div>
          )}

          {outcome && (
            <div ref={revealRef} className={styles.reveal} data-result={outcome.is_correct ? "right" : "wrong"}>
              <div className={styles.verdict}>
                <span className={styles.verdictIcon} aria-hidden="true">
                  {outcome.is_correct ? <CheckIcon /> : outcome.timed_out ? <ClockIcon /> : <CrossIcon />}
                </span>
                <span className={styles.verdictText}>
                  {outcome.is_correct ? "Correct" : outcome.timed_out ? "Time's up" : "Not quite"}
                </span>
                {outcome.is_correct && (
                  <span className={styles.earned}>
                    +{outcome.points}
                    {bonus > 0 && <small> incl. {bonus} speed bonus</small>}
                  </span>
                )}
              </div>
              {!outcome.is_correct && (
                <p className={styles.rightAnswer}>
                  The answer: <strong>{question.options[outcome.correct_index]}</strong>
                </p>
              )}
              <p className={styles.explanation}>{outcome.explanation}</p>
              {outcome.source && (
                <SourceCard source={outcome.source} onExplore={() => markExplored(session, position)} />
              )}
              <button ref={nextRef} type="button" className={styles.next} onClick={() => void next()} disabled={pending}>
                {pending ? "Loading…" : outcome.finished ? "See your results" : "Next question"}
                {!pending && <ArrowIcon size={18} />}
              </button>
            </div>
          )}
        </article>
      </div>
    </section>
  );
}

const RADIUS = 21;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * The countdown ring. It turns red for the last five seconds. Calls onExpire once when it reaches
 * zero, unless the question has been answered.
 */
function Timer({
  deadline,
  limit,
  running,
  onExpire,
}: {
  deadline: number;
  limit: number;
  running: boolean;
  onExpire: () => void;
}) {
  const [left, setLeft] = useState(() => Math.max(0, deadline - performance.now()));
  const expire = useEffectEvent(onExpire);

  useEffect(() => {
    if (!running) return;
    let fired = false;
    const tick = () => {
      const ms = Math.max(0, deadline - performance.now());
      setLeft(ms);
      if (ms <= 0 && !fired) {
        fired = true;
        expire();
      }
    };
    tick();
    const timer = window.setInterval(tick, 200);
    return () => window.clearInterval(timer);
  }, [deadline, running]);

  const seconds = Math.ceil(left / 1000);
  const share = Math.min(1, left / limit);
  const urgent = running && seconds <= 5;

  return (
    <div className={styles.timer} data-urgent={urgent || undefined} role="timer" aria-label={`${seconds} seconds left`}>
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle className={styles.timerTrack} cx="24" cy="24" r={RADIUS} />
        <circle
          className={styles.timerArc}
          cx="24"
          cy="24"
          r={RADIUS}
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - share)}
        />
      </svg>
      <span className={styles.timerValue} aria-hidden="true">
        {seconds}
      </span>
    </div>
  );
}

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}
