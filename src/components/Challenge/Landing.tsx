import Link from "next/link";
import EagleMark from "@/components/EagleMark/EagleMark";
import { ArrowIcon } from "@/components/BattleMap/icons";
import { DIFFICULTY_POINTS, QUESTION_TIME_LIMIT_MS, QUIZ_LENGTH, QUIZ_MIX, type Overview } from "@/lib/challenge/quiz";
import { DIFFICULTIES, DIFFICULTY_LABELS } from "@/lib/challenge/types";
import type { PersonalRecord } from "@/lib/challenge/stats";
import DailyCard from "./DailyCard";
import { DifficultyPips } from "./Difficulty";
import Leaderboard from "./Leaderboard";
import styles from "./Landing.module.css";

const SECONDS = QUESTION_TIME_LIMIT_MS / 1000;

/**
 * The Challenge's front page: what it is, the button that starts a quiz, today's Daily Challenge,
 * the leaderboard and how it all works.
 */
export default function Landing({
  onStart,
  onResume,
  onPlayDaily,
  onSeeResult,
  onNewDay,
  overview,
  overviewFailed,
  starting,
  error,
  dailyError,
  record,
}: {
  onStart: () => void;
  /** Set when this browser has a quiz in progress. */
  onResume?: () => void;
  onPlayDaily: () => void;
  /** Opens a finished quiz's results. */
  onSeeResult: (session: string) => void;
  /** The day turned while the page was open: load the new Daily Challenge. */
  onNewDay: () => void;
  /** Null while loading, or if loading failed. */
  overview: Overview | null;
  overviewFailed: boolean;
  /** Which button is waiting on the database, if any. */
  starting: "quiz" | "daily" | null;
  error: string | null;
  /** Why today's Daily Challenge didn't open. */
  dailyError: string | null;
  /** This browser's own record; null until the page has read it. */
  record: PersonalRecord | null;
}) {
  return (
    <>
      <section className={styles.hero}>
        <div className={styles.art} aria-hidden="true" />
        <div className={`container ${styles.heroInner}`}>
          <span className={styles.eyebrow}>
            <EagleMark size={18} />
            Alboholic Challenge
          </span>
          <h1 className={styles.title}>How well do you know Albanian history?</h1>
          <p className={styles.lead}>
            Ten questions from across the whole of Albanian history, from the Illyrian kingdoms to the Kosovo war. Every
            answer comes with the story behind it.
          </p>

          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primary}
              onClick={onStart}
              disabled={starting !== null}
              aria-busy={starting === "quiz"}
            >
              {starting === "quiz" ? "Preparing your quiz…" : "Take Quiz"}
              {starting !== "quiz" && <ArrowIcon size={18} />}
            </button>
            {onResume && (
              <button type="button" className={styles.secondary} onClick={onResume} disabled={starting !== null}>
                Continue your quiz
              </button>
            )}
          </div>
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          <a href="#daily" className={styles.dailyLink}>
            Or play today&rsquo;s Daily Challenge
          </a>

          <ul className={styles.facts}>
            <li>
              <strong>{QUIZ_LENGTH}</strong> questions
            </li>
            <li>
              <strong>{SECONDS}</strong> seconds each
            </li>
            <li>
              <strong>{DIFFICULTIES.length}</strong> levels
            </li>
            <li>
              <strong>No</strong> sign-up
            </li>
          </ul>
        </div>
      </section>

      <section id="daily" className={`container ${styles.section} ${styles.duo}`} aria-label="Daily Challenge and leaderboard">
        <DailyCard
          daily={overview?.daily ?? null}
          failed={overviewFailed}
          starting={starting}
          error={dailyError}
          onPlay={onPlayDaily}
          onSeeResult={onSeeResult}
          onNewDay={onNewDay}
        />
        <div>
          <div className={styles.headingRow}>
            <h2 className={styles.heading}>Leaderboard</h2>
            <Link href="/challenge/leaderboard" className={styles.more}>
              Full leaderboard
              <ArrowIcon size={14} />
            </Link>
          </div>
          <Leaderboard limit={5} compact onPlayDaily={onPlayDaily} onTakeQuiz={onStart} />
          {overview && overview.quizzes_played > 0 && (
            <p className={styles.note}>
              {overview.quizzes_played.toLocaleString("en")} {overview.quizzes_played === 1 ? "quiz" : "quizzes"} played on
              Alboholic so far.
            </p>
          )}
        </div>
      </section>

      {record && record.played > 0 && <YourRecord record={record} />}

      <section className={`container ${styles.section}`} aria-labelledby="how-it-works">
        <h2 id="how-it-works" className={styles.heading}>
          How it works
        </h2>
        <ol className={styles.steps}>
          <li className={styles.step}>
            <span className={styles.stepNumber}>01</span>
            <h3 className={styles.stepTitle}>Easy to master</h3>
            <p className={styles.stepText}>
              {QUIZ_MIX.easy} easy, {QUIZ_MIX.medium} medium, {QUIZ_MIX.hard} hard and {QUIZ_MIX.master} master questions,
              drawn from every period. No two quizzes are alike.
            </p>
          </li>
          <li className={styles.step}>
            <span className={styles.stepNumber}>02</span>
            <h3 className={styles.stepTitle}>{SECONDS} seconds a question</h3>
            <p className={styles.stepText}>
              Time to think, not to look it up. A quick right answer earns a small bonus, but knowing it is what counts.
            </p>
          </li>
          <li className={styles.step}>
            <span className={styles.stepNumber}>03</span>
            <h3 className={styles.stepTitle}>Points for knowledge</h3>
            <ul className={styles.ladder}>
              {DIFFICULTIES.map((difficulty) => (
                <li key={difficulty} data-level={difficulty}>
                  <DifficultyPips difficulty={difficulty} />
                  <span>{DIFFICULTY_LABELS[difficulty]}</span>
                  <strong>{DIFFICULTY_POINTS[difficulty]}</strong>
                </li>
              ))}
            </ul>
          </li>
          <li className={styles.step}>
            <span className={styles.stepNumber}>04</span>
            <h3 className={styles.stepTitle}>Learn as you play</h3>
            <p className={styles.stepText}>
              After every answer, a short explanation and a link to the full story, person or battle on Alboholic.
            </p>
          </li>
        </ol>
      </section>
    </>
  );
}

function YourRecord({ record }: { record: PersonalRecord }) {
  const accuracy = record.questions > 0 ? Math.round((100 * record.correct) / record.questions) : 0;
  return (
    <section className={`container ${styles.section}`} aria-labelledby="your-record">
      <div className={styles.headingRow}>
        <h2 id="your-record" className={styles.heading}>
          Your record
        </h2>
        <span className={styles.note}>Kept in this browser only</span>
      </div>
      <dl className={styles.record}>
        <div>
          <dt>Quizzes played</dt>
          <dd>{record.played.toLocaleString("en")}</dd>
        </div>
        <div>
          <dt>Best score</dt>
          <dd className={styles.gold}>{record.best.toLocaleString("en")}</dd>
        </div>
        <div>
          <dt>Accuracy</dt>
          <dd>{accuracy}%</dd>
        </div>
        <div>
          <dt>Day streak</dt>
          <dd>{record.streak}</dd>
        </div>
      </dl>
    </section>
  );
}
