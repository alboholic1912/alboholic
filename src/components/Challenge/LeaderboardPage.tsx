import Link from "next/link";
import EagleMark from "@/components/EagleMark/EagleMark";
import { ArrowIcon } from "@/components/BattleMap/icons";
import type { Board } from "@/lib/challenge/quiz";
import Leaderboard from "./Leaderboard";
import root from "./Challenge.module.css";
import styles from "./LeaderboardPage.module.css";

/** The full leaderboards at /challenge/leaderboard. */
export default function LeaderboardPage({ initialBoard }: { initialBoard: Board }) {
  return (
    <div className={root.root}>
      <section className={styles.hero}>
        <div className={`container ${styles.heroInner}`}>
          <span className={styles.eyebrow}>
            <EagleMark size={18} />
            Alboholic Challenge
          </span>
          <h1 className={styles.title}>Leaderboard</h1>
          <p className={styles.lead}>
            Who knows Albanian history best: today&rsquo;s Daily Challenge, this week and all time.
          </p>
          <div className={styles.links}>
            <Link href="/challenge#daily" className={styles.primary}>
              Play today&rsquo;s challenge
              <ArrowIcon size={16} />
            </Link>
            <Link href="/challenge" className={styles.secondary}>
              Take a quiz
            </Link>
          </div>
        </div>
      </section>

      <section className={`container ${styles.board}`} aria-label="Leaderboards">
        <div className={styles.boardInner}>
          <Leaderboard initialBoard={initialBoard} limit={50} />
          <ul className={styles.notes}>
            <li>Each player appears once, with their best result. Equal scores go to the faster time.</li>
            <li>Today&rsquo;s board counts the Daily Challenge only; the others count every quiz put on the board.</li>
            <li>Days and weeks follow Albanian time. A new week begins on Monday.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}
