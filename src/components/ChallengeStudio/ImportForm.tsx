"use client";

import { useActionState } from "react";
import SubmitButton from "@/components/SubmitButton/SubmitButton";
import { importQuestions, type FormState } from "@/lib/challenge/studio-actions";
import studio from "@/app/kalaja-cabb0da6/studio.module.css";
import styles from "./ChallengeStudio.module.css";

const EXAMPLE = `{
  "topic": "teuta",
  "period": "ancient",
  "source": "story:queen-teuta-the-illyrian-queen",
  "questions": [
    {
      "fact": "teuta:husband-agron",
      "category": "person",
      "difficulty": "easy",
      "q": "Teuta came to power as the widow of which Illyrian king?",
      "answers": ["Agron", "Gentius", "Bardylis", "Pleuratus"],
      "explanation": "Teuta was the wife of King Agron. When he died in 231 BC she took over the kingdom.",
      "evidence": "She was the wife of King Agron"
    }
  ]
}`;

/** Adds many questions at once from JSON. Everything is checked before anything is added. */
export default function ImportForm() {
  const [state, action] = useActionState<FormState, FormData>(importQuestions, {});

  return (
    <form action={action} className={studio.form}>
      {state.error && (
        <div className={studio.error} role="alert">
          {state.error}
        </div>
      )}
      {state.problems && (
        <div className={studio.error} role="alert">
          Nothing was imported. Fix these and paste it again:
          <ul className={styles.problemList}>
            {state.problems.slice(0, 50).map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
          {state.problems.length > 50 && <p>…and {state.problems.length - 50} more.</p>}
        </div>
      )}

      <div className={studio.field}>
        <label htmlFor="json">Questions (JSON)</label>
        <textarea id="json" name="json" rows={18} required className={styles.mono} placeholder={EXAMPLE} spellCheck={false} />
        <p className={studio.help}>
          One file as above, or a list of them: the same format as scripts/challenge/questions. The right answer comes
          first. With a source, every evidence quote must be on that page word for word.
        </p>
      </div>

      <div className={`${studio.field} ${studio.checkboxField}`}>
        <input id="approve" type="checkbox" name="approve" />
        <label htmlFor="approve">Approve them straight away (otherwise they wait in review)</label>
      </div>

      <div className={studio.actions}>
        <SubmitButton className={`${studio.button} ${studio.buttonPrimary}`} pendingText="Checking and importing…">
          Import
        </SubmitButton>
      </div>
    </form>
  );
}
