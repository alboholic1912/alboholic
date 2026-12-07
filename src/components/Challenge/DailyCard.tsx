"use client";

import { ArrowIcon } from "@/components/BattleMap/icons";
import { QUIZ_LENGTH, type Overview } from "@/lib/challenge/quiz";
import Countdown from "./Countdown";
import { formatDay } from "./time";
import styles from "./DailyCard.module.css";

/**
 * Today's Daily Challenge on the Challenge's front page: the same ten questions for everyone, one
 * go each. Shows the visitor's own go once they have started it, and when the next one begins.
 */
export default function DailyCard({
  daily,
  failed,
  starting,
  error,
  onPlay,
  onSeeResult,
  onNewDay,
}: {
  /** Null while loading, or if loading failed. */
  daily: Overview["daily"] | null;
  failed: boolean;
  /** Which button on the page is waiting on the database, if any. */
  starting: "quiz" | "daily" | null;
  /** Why the challenge didn't open. */
  error: string | null;
  onPlay: () => void;
  onSeeResult: (session: string) => void;
  /** The day turned while the page was open. */
  onNewDay: () => void;
}) {
  const mine = daily?.mine ?? null;
  const total = daily?.total ?? QUIZ_LENGTH;

  return (
    <article className={styles.card} aria-labelledby="daily-title" aria-busy={!daily && !failed}>
      <div className={styles.head}>
        <span className={styles.eyebrow}>Daily Challenge</span>
        {daily && <span className={styles.date}>{formatDay(daily.day)}</span>}
      </div>

      {mine?.status === "finished" ? (
        <>
          <h2 id="daily-title" className={styles.title}>
            Today&rsquo;s challenge: done
          </h2>
          <p className={styles.result}>
            <strong>{mine.score.toLocaleString("en")}</strong>
            <span>
              points · {mine.correct_count} of {mine.total} right
            </span>
          </p>
          <p className={styles.text}>
            {mine.submitted
              ? "Your score is on today's leaderboard."
              : "Put your score on today's leaderboard from your result."}
          </p>
          <div className={styles.actions}>
            <button type="button" className={styles.secondary} onClick={() => onSeeResult(mine.session)} disabled={starting !== null}>
              See your result
            </button>
          </div>
        </>
      ) : (
        <>
          <h2 id="daily-title" className={styles.title}>
            {mine ? "Your challenge is waiting" : "Today’s ten questions"}
          </h2>
          <p className={styles.text}>
            {mine
              ? `${mine.answered} of ${mine.total} answered. Pick up where you left off; the clock on the question you were on kept running.`
              : `The same ${total} questions for everyone today, from across Albanian history. One go each, then see where you stand.`}
          </p>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primary}
              onClick={onPlay}
              disabled={starting !== null}
              aria-busy={starting === "daily"}
            >
              {starting === "daily" ? "Opening the challenge…" : mine ? "Continue today's challenge" : "Play today's challenge"}
              {starting !== "daily" && <ArrowIcon size={16} />}
            </button>
          </div>
        </>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <p className={styles.meta}>
        {daily ? (
          <>
            <span>
              Next challenge in <Countdown to={daily.next_day} onDone={onNewDay} />
            </span>
            {daily.players > 0 && (
              <span>
                {daily.players.toLocaleString("en")} {daily.players === 1 ? "player" : "players"} today
              </span>
            )}
          </>
        ) : failed ? (
          <span>A new challenge every day at midnight, Albanian time.</span>
        ) : (
          <span className={styles.placeholder} aria-hidden="true" />
        )}
      </p>
    </article>
  );
}
