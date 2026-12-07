import Link from "next/link";
import { ArrowIcon } from "@/components/BattleMap/icons";
import EagleMark from "@/components/EagleMark/EagleMark";
import { DIFFICULTY_POINTS, QUIZ_LENGTH } from "@/lib/challenge/quiz";
import { DIFFICULTIES, DIFFICULTY_LABELS } from "@/lib/challenge/types";
import styles from "./ChallengeTeaser.module.css";

/** The home page's invitation to the Alboholic Challenge at /challenge. */
export default function ChallengeTeaser() {
  return (
    <section className={styles.section}>
      <div className="container">
        <Link href="/challenge" className={styles.panel}>
          <span className={styles.mark} aria-hidden="true">
            <EagleMark size={260} />
          </span>
          <span className={styles.text}>
            <span className={styles.eyebrow}>Alboholic Challenge</span>
            <span className={styles.title}>How well do you know Albanian history?</span>
            <span className={styles.lead}>
              {QUIZ_LENGTH} questions from Illyria to Kosovo, easy to master. Every answer comes with the story behind it.
            </span>
            <span className={styles.cta}>
              Take Quiz
              <ArrowIcon size={18} />
            </span>
          </span>
          <ul className={styles.ladder} aria-hidden="true">
            {DIFFICULTIES.map((difficulty) => (
              <li key={difficulty} data-level={difficulty}>
                <span>{DIFFICULTY_LABELS[difficulty]}</span>
                <strong>{DIFFICULTY_POINTS[difficulty]}</strong>
              </li>
            ))}
          </ul>
        </Link>
      </div>
    </section>
  );
}
