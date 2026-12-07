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
            Who knows Albanian history best, this week and all time.
          </p>
          <div className={styles.links}>
            <Link href="/challenge" className={styles.primary}>
              Take a quiz
              <ArrowIcon size={16} />
            </Link>
          </div>
        </div>
      </section>

      <section className={`container ${styles.board}`} aria-label="Leaderboards">
        <div className={styles.boardInner}>
          <Leaderboard initialBoard={initialBoard} limit={50} />
          <ul className={styles.notes}>
            <li>Each player appears once, with their best result. Equal scores go to the faster time.</li>
            <li>Weeks follow Albanian time. A new week begins on Monday.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}
