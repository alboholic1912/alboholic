import { DIFFICULTY_LABELS, type AnswerLetter, type Difficulty } from "@/lib/challenge/types";
import styles from "./ChallengeStudio.module.css";

/**
 * A question as a visitor sees it once they have answered: the four answers (in this order here;
 * the quiz shuffles them), the right one marked, and the explanation.
 */
export default function QuestionPreview({
  question,
  options,
  correct,
  explanation,
  difficulty,
}: {
  question: string;
  options: Record<AnswerLetter, string>;
  correct: AnswerLetter | "";
  explanation: string;
  difficulty: Difficulty | "";
}) {
  return (
    <section className={styles.preview} aria-label="Preview">
      <span className={styles.previewLabel}>
        Preview{difficulty ? ` · ${DIFFICULTY_LABELS[difficulty]}` : ""}
      </span>
      <p className={styles.previewQuestion}>{question || "The question appears here."}</p>
      <div className={styles.previewOptions}>
        {(Object.keys(options) as AnswerLetter[]).map((letter) => (
          <div key={letter} className={`${styles.previewOption} ${letter === correct ? styles.previewRight : ""}`}>
            <span aria-hidden="true">{letter.toUpperCase()}</span>
            {options[letter] || "…"}
            {letter === correct && <span className="visually-hidden"> (right answer)</span>}
          </div>
        ))}
      </div>
      {explanation && <p className={styles.previewExplanation}>{explanation}</p>}
      <p className={styles.previewNote}>The quiz shows the answers in a different order each time.</p>
    </section>
  );
}
