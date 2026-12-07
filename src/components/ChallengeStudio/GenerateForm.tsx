"use client";

import { useActionState } from "react";
import SubmitButton from "@/components/SubmitButton/SubmitButton";
import { AI_MODELS, DEFAULT_AI_MODEL } from "@/lib/ai/models";
import { generateQuestions, type FormState } from "@/lib/challenge/studio-actions";
import { SOURCE_LABELS, SOURCE_TYPES } from "@/lib/challenge/studio-common";
import { DIFFICULTIES, DIFFICULTY_LABELS } from "@/lib/challenge/types";
import type { SourceOption } from "./QuestionForm";
import studio from "@/app/kalaja-cabb0da6/studio.module.css";

export interface GenerateSource extends SourceOption {
  live: number;
  review: number;
}

/** Asks the AI for new questions from one page. Nothing happens until the button is pressed. */
export default function GenerateForm({ sources, defaultSource }: { sources: GenerateSource[]; defaultSource: string }) {
  const [state, action] = useActionState<FormState, FormData>(generateQuestions, {});
  const published = sources.filter((source) => source.published);

  return (
    <form action={action} className={studio.form}>
      {state.error && (
        <div className={studio.error} role="alert">
          {state.error}
        </div>
      )}

      <div className={studio.field}>
        <label htmlFor="source">Page</label>
        <select id="source" name="source" required defaultValue={defaultSource}>
          <option value="" disabled>
            Pick a published page
          </option>
          {SOURCE_TYPES.map((type) => (
            <optgroup key={type} label={`${SOURCE_LABELS[type]} pages`}>
              {published
                .filter((source) => source.type === type)
                .map((source) => (
                  <option key={source.id} value={`${type}:${source.id}`}>
                    {source.title} — {source.live} in the quiz{source.review ? `, ${source.review} in review` : ""}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <p className={studio.help}>Questions are written from this page only, and each must quote it word for word.</p>
      </div>

      <div className={studio.field}>
        <label htmlFor="count">How many questions</label>
        <input id="count" type="number" name="count" min={1} max={10} defaultValue={6} required />
      </div>

      <div className={studio.field}>
        <label htmlFor="difficulty">Difficulty</label>
        <select id="difficulty" name="difficulty" defaultValue="">
          <option value="">A mix, mostly easy and medium</option>
          {DIFFICULTIES.map((level) => (
            <option key={level} value={level}>
              All {DIFFICULTY_LABELS[level].toLowerCase()}
            </option>
          ))}
        </select>
      </div>

      <div className={studio.field}>
        <label htmlFor="model">Model</label>
        <select id="model" name="model" defaultValue={DEFAULT_AI_MODEL}>
          {AI_MODELS.map((model) => (
            <option key={model.id} value={model.id}>
              {model.label} — {model.description}
            </option>
          ))}
        </select>
      </div>

      <div className={studio.field}>
        <label htmlFor="notes">Anything to focus on (optional)</label>
        <textarea id="notes" name="notes" rows={2} maxLength={500} placeholder="e.g. the treaty's terms, or the people around him" />
      </div>

      <div className={studio.actions}>
        <SubmitButton className={`${studio.button} ${studio.buttonPrimary}`} pendingText="Writing and checking questions…">
          Generate questions
        </SubmitButton>
      </div>
    </form>
  );
}
