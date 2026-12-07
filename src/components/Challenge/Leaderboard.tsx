"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { fetchLeaderboard } from "@/lib/challenge/client";
import { BOARDS, BOARD_LABELS, type Board, type BoardEntry, type Leaderboard as BoardData } from "@/lib/challenge/quiz";
import { formatDate } from "./time";
import styles from "./Leaderboard.module.css";

const EMPTY: Record<Board, { title: string; text: string }> = {
  daily: {
    title: "No one is on today's board yet",
    text: "Play today's challenge and put your score here first.",
  },
  weekly: {
    title: "The week's board is waiting",
    text: "Take a quiz and be the first name on it this week.",
  },
  alltime: {
    title: "The board is waiting for its first name",
    text: "Take a quiz and put your score on it.",
  },
};

/**
 * The three leaderboards behind tabs. Each lists every player once, with their best result there,
 * and the visitor's own place even when it is below the top. `compact` is the short version for
 * the Challenge's front page.
 */
export default function Leaderboard({
  initialBoard = "daily",
  limit,
  compact = false,
  onPlayDaily,
  onTakeQuiz,
}: {
  initialBoard?: Board;
  limit: number;
  compact?: boolean;
  /** Start the Daily Challenge or a quiz from an empty board; links to /challenge if not given. */
  onPlayDaily?: () => void;
  onTakeQuiz?: () => void;
}) {
  const [board, setBoard] = useState<Board>(initialBoard);
  const [boards, setBoards] = useState<Partial<Record<Board, BoardData>>>({});
  const [failed, setFailed] = useState<Partial<Record<Board, boolean>>>({});
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (boards[board] || failed[board]) return;
    let live = true;
    fetchLeaderboard(board, limit).then(
      (data) => live && setBoards((loaded) => ({ ...loaded, [board]: data })),
      () => live && setFailed((failures) => ({ ...failures, [board]: true })),
    );
    return () => {
      live = false;
    };
  }, [board, limit, boards, failed]);

  function onTabKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (BOARDS.indexOf(board) + step + BOARDS.length) % BOARDS.length;
    setBoard(BOARDS[next]);
    tabs.current[next]?.focus();
  }

  const data = boards[board];
  const id = compact ? "board-preview" : "board";

  return (
    <div className={styles.board} data-compact={compact || undefined}>
      <div className={styles.tabs} role="tablist" aria-label="Leaderboards" onKeyDown={onTabKey}>
        {BOARDS.map((name, index) => (
          <button
            key={name}
            ref={(element) => {
              tabs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`${id}-tab-${name}`}
            aria-selected={board === name}
            aria-controls={`${id}-panel`}
            tabIndex={board === name ? 0 : -1}
            className={styles.tab}
            onClick={() => setBoard(name)}
          >
            {BOARD_LABELS[name]}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${board}`} className={styles.panel}>
        {failed[board] ? (
          <div className={styles.message}>
            <p>We couldn&rsquo;t load the leaderboard.</p>
            <button
              type="button"
              className={styles.retry}
              onClick={() => setFailed((failures) => ({ ...failures, [board]: false }))}
            >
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
            <p className={styles.emptyTitle}>{EMPTY[board].title}</p>
            <p>{EMPTY[board].text}</p>
            <EmptyAction board={board} onPlayDaily={onPlayDaily} onTakeQuiz={onTakeQuiz} />
          </div>
        ) : (
          <BoardTable data={data} compact={compact} />
        )}
      </div>
    </div>
  );
}

function EmptyAction({
  board,
  onPlayDaily,
  onTakeQuiz,
}: {
  board: Board;
  onPlayDaily?: () => void;
  onTakeQuiz?: () => void;
}) {
  const label = board === "daily" ? "Play today's challenge" : "Take Quiz";
  const action = board === "daily" ? onPlayDaily : onTakeQuiz;
  if (action) {
    return (
      <button type="button" className={styles.emptyAction} onClick={action}>
        {label}
      </button>
    );
  }
  return (
    <Link href={board === "daily" ? "/challenge#daily" : "/challenge"} className={styles.emptyAction}>
      {label}
    </Link>
  );
}

function BoardTable({ data, compact }: { data: BoardData; compact: boolean }) {
  const meShown = data.entries.some((entry) => entry.is_me);
  return (
    <>
      <table className={styles.table}>
        <caption className="visually-hidden">
          {BOARD_LABELS[data.board]}: {data.players} {data.players === 1 ? "player" : "players"}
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
        {data.players.toLocaleString("en")} {data.players === 1 ? "player" : "players"}
        {data.board === "daily" && " today"}
        {data.board === "weekly" && " this week"} · ranked by score, then time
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
