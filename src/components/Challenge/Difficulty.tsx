import { DIFFICULTIES, DIFFICULTY_LABELS, type Difficulty } from "@/lib/challenge/types";
import styles from "./Difficulty.module.css";

/** One to four marks for the level; master's are gold. */
export function DifficultyPips({ difficulty }: { difficulty: Difficulty }) {
  const level = DIFFICULTIES.indexOf(difficulty) + 1;
  return (
    <span className={styles.pips} data-level={difficulty} aria-hidden="true">
      {DIFFICULTIES.map((_, index) => (
        <span key={index} className={index < level ? styles.on : undefined} />
      ))}
    </span>
  );
}

/** The level of a question and what a right answer is worth. */
export default function DifficultyBadge({ difficulty, points }: { difficulty: Difficulty; points?: number }) {
  return (
    <span className={styles.badge} data-level={difficulty}>
      <DifficultyPips difficulty={difficulty} />
      <span className={styles.label}>{DIFFICULTY_LABELS[difficulty]}</span>
      {points !== undefined && <span className={styles.points}>{points} pts</span>}
    </span>
  );
}
