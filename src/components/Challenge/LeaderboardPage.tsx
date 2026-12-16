import Link from "next/link";
import EagleMark from "@/components/EagleMark/EagleMark";
import { ArrowIcon } from "@/components/BattleMap/icons";
import Leaderboard from "./Leaderboard";
import root from "./Challenge.module.css";
import styles from "./LeaderboardPage.module.css";

/** The full leaderboard at /challenge/leaderboard. */
export default function LeaderboardPage() {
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
            Who knows Albanian history best, of all time.
          </p>
          <div className={styles.links}>
            <Link href="/challenge" className={styles.primary}>
              Take a quiz
              <ArrowIcon size={16} />
            </Link>
          </div>
        </div>
      </section>

      <section className={`container ${styles.board}`} aria-label="Leaderboard">
        <div className={styles.boardInner}>
          <Leaderboard limit={50} />
          <ul className={styles.notes}>
            <li>Each player appears once, with their best result. Equal scores go to the faster time.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}
