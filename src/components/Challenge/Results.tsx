"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowIcon } from "@/components/BattleMap/icons";
import { copyText } from "@/components/ShareButton/copyText";
import { markExplored } from "@/lib/challenge/client";
import type { QuizResults, ResultQuestion, SourceLink } from "@/lib/challenge/quiz";
import { DIFFICULTY_LABELS } from "@/lib/challenge/types";
import type { PersonalRecord } from "@/lib/challenge/stats";
import Countdown from "./Countdown";
import DifficultyBadge, { DifficultyPips } from "./Difficulty";
import SourceCard from "./SourceCard";
import SubmitScore from "./SubmitScore";
import { formatDay } from "./time";
import styles from "./Results.module.css";

/** What the score says, by the share of right answers. */
function verdict(accuracy: number): { title: string; text: string } {
  if (accuracy === 100) return { title: "Flawless", text: "Every question answered. You know Albanian history as well as anyone." };
  if (accuracy >= 80) return { title: "Outstanding", text: "A commanding performance. Few will match it." };
  if (accuracy >= 60) return { title: "Well fought", text: "A strong showing. The stories below will take you further." };
  if (accuracy >= 40) return { title: "Holding the line", text: "A solid foundation. Every story you read sharpens the next attempt." };
  return { title: "The journey begins", text: "Every expert started here. Read the stories behind the questions and try again." };
}

function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The pages behind the quiz, those behind missed questions first, each once. */
function furtherReading(questions: ResultQuestion[], limit: number): SourceLink[] {
  const ordered = [...questions].sort((a, b) => Number(a.is_correct) - Number(b.is_correct));
  const seen = new Set<string>();
  const pages: SourceLink[] = [];
  for (const question of ordered) {
    if (!question.source) continue;
    const key = `${question.source.type}:${question.source.slug}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pages.push(question.source);
    if (pages.length === limit) break;
  }
  return pages;
}

export default function Results({
  results,
  failed,
  newBest,
  record,
  onRetry,
  onPlayAgain,
  onHome,
  starting,
}: {
  /** Null while loading, or if loading failed. */
  results: QuizResults | null;
  failed: boolean;
  newBest: boolean;
  record: PersonalRecord | null;
  onRetry: () => void;
  onPlayAgain: () => void;
  onHome: () => void;
  starting: boolean;
}) {
  if (!results) {
    return (
      <section className={`container ${styles.waiting}`}>
        {failed ? (
          <div className={styles.failure} role="alert">
            <p>We couldn&rsquo;t load your results. Check your connection and try again.</p>
            <button type="button" onClick={onRetry}>
              Try again
            </button>
          </div>
        ) : (
          <p className={styles.loading} role="status">
            Counting your score…
          </p>
        )}
      </section>
    );
  }

  return (
    <ResultsView
      results={results}
      newBest={newBest}
      record={record}
      onPlayAgain={onPlayAgain}
      onHome={onHome}
      starting={starting}
    />
  );
}

function ResultsView({
  results,
  newBest,
  record,
  onPlayAgain,
  onHome,
  starting,
}: {
  results: QuizResults;
  newBest: boolean;
  record: PersonalRecord | null;
  onPlayAgain: () => void;
  onHome: () => void;
  starting: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { title, text } = verdict(results.accuracy);
  const missed = results.questions.filter((question) => !question.is_correct);
  const reviewed = showAll || missed.length === 0 ? results.questions : missed;
  const reading = furtherReading(results.questions, 6);
  const daily = results.mode === "daily";

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <>
      <section className={styles.hero}>
        <div className={`container ${styles.heroInner}`}>
          <span className={styles.eyebrow}>
            {daily && results.day ? `Daily Challenge · ${formatDay(results.day, false)}` : "Your result"}
          </span>
          <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
            {title}
          </h1>
          <p className={styles.verdictText}>{text}</p>

          <div className={styles.scoreBlock}>
            <CountUp value={results.score} className={styles.score} />
            <span className={styles.scoreLabel}>
              points <span className={styles.scoreMax}>of {results.max_score.toLocaleString("en")} possible</span>
            </span>
            {newBest && <span className={styles.best}>New personal best</span>}
          </div>

          <dl className={styles.stats}>
            <div>
              <dt>Correct</dt>
              <dd>
                {results.correct_count}
                <small>/{results.total}</small>
              </dd>
            </div>
            <div>
              <dt>Incorrect</dt>
              <dd>{results.total - results.correct_count}</dd>
            </div>
            <div>
              <dt>Accuracy</dt>
              <dd>{results.accuracy}%</dd>
            </div>
            <div>
              <dt>Time</dt>
              <dd>{formatDuration(results.duration_ms)}</dd>
            </div>
          </dl>

          <SubmitScore results={results} />

          <div className={styles.actions}>
            <button type="button" className={styles.primary} onClick={onPlayAgain} disabled={starting} aria-busy={starting}>
              {starting ? "Preparing your quiz…" : daily ? "Take a quiz" : "Play again"}
              {!starting && <ArrowIcon size={18} />}
            </button>
            <ShareResult results={results} />
            <button type="button" className={styles.textButton} onClick={onHome}>
              Challenge home
            </button>
          </div>
          {record && record.played > 1 && (
            <p className={styles.recordLine}>
              {record.played} quizzes played · best {record.best.toLocaleString("en")}
              {record.streak > 1 && ` · ${record.streak}-day streak`}
            </p>
          )}
          {daily && (
            <p className={styles.recordLine}>
              The next Daily Challenge begins in <Countdown to={results.next_day} />.
            </p>
          )}
        </div>
      </section>

      <section className={`container ${styles.section}`} aria-labelledby="by-difficulty">
        <h2 id="by-difficulty" className={styles.heading}>
          By difficulty
        </h2>
        <ul className={styles.levels}>
          {results.by_difficulty.map((level) => (
            <li key={level.difficulty} data-level={level.difficulty}>
              <span className={styles.levelName}>
                <DifficultyPips difficulty={level.difficulty} />
                {DIFFICULTY_LABELS[level.difficulty]}
              </span>
              <span className={styles.levelBar} aria-hidden="true">
                <span style={{ width: `${(100 * level.correct) / level.total}%` }} />
              </span>
              <span className={styles.levelScore}>
                {level.correct} of {level.total}
              </span>
              <span className={styles.levelPoints}>{level.points.toLocaleString("en")} pts</span>
            </li>
          ))}
        </ul>
      </section>

      <section className={`container ${styles.section}`} aria-labelledby="review">
        <div className={styles.headingRow}>
          <h2 id="review" className={styles.heading}>
            {missed.length === 0 ? "Every answer right" : "Review your answers"}
          </h2>
          {missed.length > 0 && missed.length < results.questions.length && (
            <button type="button" className={styles.toggle} onClick={() => setShowAll((value) => !value)} aria-expanded={showAll}>
              {showAll ? `Show only the ${missed.length} missed` : `Show all ${results.questions.length}`}
            </button>
          )}
        </div>
        <ol className={styles.review}>
          {reviewed.map((question) => (
            <ReviewItem key={question.position} question={question} session={results.session} />
          ))}
        </ol>
      </section>

      {reading.length > 0 && (
        <section className={`container ${styles.section} ${styles.last}`} aria-labelledby="keep-exploring">
          <h2 id="keep-exploring" className={styles.heading}>
            Keep exploring
          </h2>
          <p className={styles.sectionLead}>The stories, people and battles behind your questions.</p>
          <div className={styles.reading}>
            {reading.map((source) => (
              <SourceCard key={`${source.type}:${source.slug}`} source={source} layout="tile" />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function ReviewItem({ question, session }: { question: ResultQuestion; session: string }) {
  const chosen = question.chosen_index === null ? null : question.options[question.chosen_index];
  return (
    <li className={styles.item} data-result={question.is_correct ? "right" : "wrong"}>
      <div className={styles.itemMeta}>
        <span className={styles.itemNumber}>Question {question.position}</span>
        <DifficultyBadge difficulty={question.difficulty} />
        <span className={styles.itemPoints}>{question.is_correct ? `+${question.points}` : "0"} pts</span>
      </div>
      <h3 className={styles.itemQuestion}>{question.question}</h3>
      <dl className={styles.answers}>
        {!question.is_correct && (
          <div className={styles.yours}>
            <dt>Your answer</dt>
            <dd>{question.timed_out ? "No answer: time ran out" : chosen}</dd>
          </div>
        )}
        <div className={styles.right}>
          <dt>{question.is_correct ? "Your answer, correct" : "Right answer"}</dt>
          <dd>{question.options[question.correct_index]}</dd>
        </div>
      </dl>
      <p className={styles.itemExplanation}>{question.explanation}</p>
      {question.source && (
        <SourceCard source={question.source} onExplore={() => markExplored(session, question.position)} />
      )}
    </li>
  );
}

/** The score, counting up once when the results appear. */
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function CountUp({ value, className }: { value: number; className?: string }) {
  const [shown, setShown] = useState(() => (reducedMotion() ? value : 0));

  useEffect(() => {
    if (reducedMotion()) return;
    const duration = 1100;
    const begin = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const progress = Math.min(1, (now - begin) / duration);
      setShown(Math.round(value * (1 - Math.pow(1 - progress, 3))));
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return (
    <span className={className}>
      <span aria-hidden="true">{shown.toLocaleString("en")}</span>
      <span className="visually-hidden">{value.toLocaleString("en")}</span>
    </span>
  );
}

/**
 * Shares the result as words and a link to the Challenge. Phones and tablets get their own share
 * menu; computers copy it, saying so for a moment.
 */
function ShareResult({ results }: { results: QuizResults }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function share() {
    const url = new URL("/challenge", window.location.origin).toString();
    const where = results.mode === "daily" ? "today’s Alboholic Daily Challenge" : "the Alboholic Challenge";
    const text = `I scored ${results.score.toLocaleString("en")} points on ${where}, with ${results.correct_count} of ${results.total} right. How well do you know Albanian history?`;

    if (window.matchMedia("(pointer: coarse)").matches && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Alboholic Challenge", text, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }

    if (await copyText(`${text} ${url}`)) {
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2200);
    }
  }

  return (
    <button type="button" className={styles.secondary} onClick={share}>
      <ShareIcon />
      <span aria-live="polite">{copied ? "Copied to share" : "Share result"}</span>
    </button>
  );
}

function ShareIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
    </svg>
  );
}
