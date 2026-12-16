"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { fetchLeaderboard } from "@/lib/challenge/client";
import type { BoardEntry, Leaderboard as BoardData } from "@/lib/challenge/quiz";
import { formatDate } from "./time";
import styles from "./Leaderboard.module.css";

/**
 * The all-time leaderboard. It lists every player once, with their best result, and the
 * visitor's own place even when it is below the top. `compact` is the short version for the
 * Challenge's front page.
 */
export default function Leaderboard({
  limit,
  compact = false,
  onTakeQuiz,
}: {
  limit: number;
  compact?: boolean;
  /** Start a quiz from an empty board; links to /challenge if not given. */
  onTakeQuiz?: () => void;
}) {
  const [data, setData] = useState<BoardData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (data || failed) return;
    let live = true;
    fetchLeaderboard("alltime", limit).then(
      (loaded) => live && setData(loaded),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [limit, data, failed]);

  return (
    <div className={styles.board} data-compact={compact || undefined}>
      <div className={styles.panel}>
        {failed ? (
          <div className={styles.message}>
            <p>We couldn&rsquo;t load the leaderboard.</p>
            <button type="button" className={styles.retry} onClick={() => setFailed(false)}>
              Try again
            </button>
          </div>
        ) : !data ? (
          <ol className={styles.skeleton} aria-label="Loading the leaderboard">
            {Array.from({ length: Math.min(limit, 5) }, (_, index) => (
              <li key={index} />
            ))}
          </ol>
        ) : data.entries.length === 0 ? (
          <div className={styles.empty}>
            <p className={styles.emptyTitle}>The board is waiting for its first name</p>
            <p>Take a quiz and put your score on it.</p>
            <EmptyAction onTakeQuiz={onTakeQuiz} />
          </div>
        ) : (
          <BoardTable data={data} compact={compact} />
        )}
      </div>
    </div>
  );
}

function EmptyAction({ onTakeQuiz }: { onTakeQuiz?: () => void }) {
  if (onTakeQuiz) {
    return (
      <button type="button" className={styles.emptyAction} onClick={onTakeQuiz}>
        Take Quiz
      </button>
    );
  }
  return (
    <Link href="/challenge" className={styles.emptyAction}>
      Take Quiz
    </Link>
  );
}

function BoardTable({ data, compact }: { data: BoardData; compact: boolean }) {
  const meShown = data.entries.some((entry) => entry.is_me);
  return (
    <>
      <table className={styles.table}>
        <caption className="visually-hidden">
          All time: {data.players} {data.players === 1 ? "player" : "players"}
        </caption>
        <thead>
          <tr>
            <th scope="col" className={styles.rankCell}>
              Rank
            </th>
            <th scope="col">Player</th>
            {!compact && (
              <>
                <th scope="col" className={styles.numCell}>
                  Correct
                </th>
                <th scope="col" className={styles.dateCell}>
                  Date
                </th>
              </>
            )}
            <th scope="col" className={styles.numCell}>
              Score
            </th>
          </tr>
        </thead>
        <tbody>
          {data.entries.map((entry) => (
            <Row key={`${entry.rank}-${entry.name}`} entry={entry} compact={compact} />
          ))}
          {data.me && !meShown && (
            <>
              <tr className={styles.gap} aria-hidden="true">
                <td colSpan={compact ? 3 : 5}>···</td>
              </tr>
              <Row entry={data.me} compact={compact} />
            </>
          )}
        </tbody>
      </table>
      <p className={styles.meta}>
        {data.players.toLocaleString("en")} {data.players === 1 ? "player" : "players"} · ranked by score, then time
      </p>
    </>
  );
}

function Row({ entry, compact }: { entry: BoardEntry; compact: boolean }) {
  return (
    <tr data-me={entry.is_me || undefined} data-podium={entry.rank <= 3 || undefined} aria-current={entry.is_me || undefined}>
      <td className={styles.rankCell}>
        <span className={styles.rank}>{entry.rank}</span>
      </td>
      <td className={styles.nameCell}>
        <span className={styles.name}>{entry.name}</span>
        {entry.is_me && <span className={styles.you}>You</span>}
      </td>
      {!compact && (
        <>
          <td className={styles.numCell}>
            {entry.correct}
            <span className={styles.of}>/{entry.total}</span>
          </td>
          <td className={styles.dateCell}>{formatDate(entry.finished_at)}</td>
        </>
      )}
      <td className={`${styles.numCell} ${styles.score}`}>{entry.score.toLocaleString("en")}</td>
    </tr>
  );
}
