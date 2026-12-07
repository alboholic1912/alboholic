import { DIFFICULTY_LABELS, type Difficulty, type QuestionStatus } from "@/lib/challenge/types";
import { STATUS_LABELS } from "@/lib/challenge/studio-common";
import styles from "./ChallengeStudio.module.css";

export function StatusTag({ status, active = true }: { status: QuestionStatus; active?: boolean }) {
  return (
    <>
      <span className={`${styles.tag} ${styles[`status_${status}`]}`}>{STATUS_LABELS[status]}</span>
      {status === "approved" && !active && <span className={`${styles.tag} ${styles.inactive}`}>Out of the quiz</span>}
    </>
  );
}

export function LevelTag({ difficulty }: { difficulty: Difficulty }) {
  return <span className={`${styles.tag} ${styles.tagLevel}`}>{DIFFICULTY_LABELS[difficulty]}</span>;
}
