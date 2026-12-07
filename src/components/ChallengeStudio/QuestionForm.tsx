"use client";

import { useActionState, useId, useState, type ReactNode } from "react";
import SubmitButton from "@/components/SubmitButton/SubmitButton";
import { saveQuestion, type FormState } from "@/lib/challenge/studio-actions";
import { SOURCE_LABELS, SOURCE_TYPES, STATUS_LABELS } from "@/lib/challenge/studio-common";
import {
  ANSWER_LETTERS,
  CHALLENGE_CATEGORIES,
  CHALLENGE_PERIODS,
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  PERIOD_LABELS,
  type AnswerLetter,
  type Difficulty,
  type QuestionRow,
  type QuestionSourceType,
  type QuestionStatus,
} from "@/lib/challenge/types";
import QuestionPreview from "./QuestionPreview";
import studio from "@/app/kalaja-cabb0da6/studio.module.css";
import styles from "./ChallengeStudio.module.css";

export interface SourceOption {
  type: QuestionSourceType;
  id: string;
  title: string;
  published: boolean;
}

const CATEGORY_LABELS: Record<(typeof CHALLENGE_CATEGORIES)[number], string> = {
  date: "Date",
  person: "Person",
  place: "Place",
  event: "Event",
  military: "Military",
  politics: "Politics",
  culture: "Culture",
  consequence: "Consequence",
};

/**
 * Writes a new question or edits one: every field of the bank's row, with a preview of how it
 * looks once answered. The database checks it all again when it is saved.
 */
export default function QuestionForm({
  question,
  sources,
  topics,
  defaultSource,
  aside,
}: {
  /** Null for a new question. */
  question: QuestionRow | null;
  sources: SourceOption[];
  topics: string[];
  /** "story:<id>" to start a new question from that page. */
  defaultSource?: string;
  /** Shown under the preview: stats, approval buttons and the like. */
  aside?: ReactNode;
}) {
  const [state, action] = useActionState<FormState, FormData>(saveQuestion, {});
  const topicsId = useId();
  const [text, setText] = useState(question?.question ?? "");
  const [options, setOptions] = useState<Record<AnswerLetter, string>>({
    a: question?.option_a ?? "",
    b: question?.option_b ?? "",
    c: question?.option_c ?? "",
    d: question?.option_d ?? "",
  });
  const [correct, setCorrect] = useState<AnswerLetter | "">(question?.correct_answer ?? "a");
  const [explanation, setExplanation] = useState(question?.explanation ?? "");
  const [difficulty, setDifficulty] = useState<Difficulty | "">(question?.difficulty ?? "");

  const currentSource = question?.source_type && question.source_id ? `${question.source_type}:${question.source_id}` : (defaultSource ?? "");
  const status: QuestionStatus = question?.status ?? "approved";

  return (
    <div className={styles.editor}>
      <form action={action} className={studio.form}>
        {question && <input type="hidden" name="id" value={question.id} />}

        {state.error && (
          <div className={studio.error} role="alert">
            {state.error}
          </div>
        )}
        {state.problems && (
          <div className={studio.error} role="alert">
            Fix these first:
            <ul className={styles.problemList}>
              {state.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </div>
        )}

        <div className={studio.field}>
          <label htmlFor="question">Question</label>
          <textarea
            id="question"
            name="question"
            rows={3}
            maxLength={300}
            required
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <p className={studio.help}>Clear on its own, without the page, and not giving the answer away. 10–300 characters.</p>
        </div>

        <fieldset className={studio.section}>
          <legend className={studio.sectionTitle}>Answers</legend>
          <p className={studio.help}>Mark the right one. The quiz shuffles them for every visitor.</p>
          <div className={studio.field}>
            {ANSWER_LETTERS.map((letter) => (
              <div key={letter} className={`${styles.option} ${letter === correct ? styles.optionRight : ""}`}>
                <input
                  type="radio"
                  name="correct_answer"
                  value={letter}
                  checked={letter === correct}
                  onChange={() => setCorrect(letter)}
                  aria-label={`Answer ${letter.toUpperCase()} is right`}
                />
                <input
                  type="text"
                  name={`option_${letter}`}
                  maxLength={150}
                  required
                  value={options[letter]}
                  onChange={(event) => setOptions((current) => ({ ...current, [letter]: event.target.value }))}
                  aria-label={`Answer ${letter.toUpperCase()}`}
                />
              </div>
            ))}
          </div>
        </fieldset>

        <div className={studio.field}>
          <label htmlFor="explanation">Explanation</label>
          <textarea
            id="explanation"
            name="explanation"
            rows={4}
            maxLength={800}
            required
            value={explanation}
            onChange={(event) => setExplanation(event.target.value)}
          />
          <p className={studio.help}>Shown after the answer: why it&rsquo;s right, and one more thing worth knowing. 20–800 characters.</p>
        </div>

        <div className={styles.twoCols}>
          <div className={studio.field}>
            <label htmlFor="difficulty">Difficulty</label>
            <select
              id="difficulty"
              name="difficulty"
              required
              value={difficulty}
              onChange={(event) => setDifficulty(event.target.value as Difficulty)}
            >
              <option value="" disabled>
                Pick one
              </option>
              {DIFFICULTIES.map((level) => (
                <option key={level} value={level}>
                  {DIFFICULTY_LABELS[level]}
                </option>
              ))}
            </select>
          </div>
          <div className={studio.field}>
            <label htmlFor="historical_period">Historical period</label>
            <select id="historical_period" name="historical_period" required defaultValue={question?.historical_period ?? ""}>
              <option value="" disabled>
                Pick one
              </option>
              {CHALLENGE_PERIODS.map((period) => (
                <option key={period} value={period}>
                  {PERIOD_LABELS[period]}
                </option>
              ))}
            </select>
          </div>
          <div className={studio.field}>
            <label htmlFor="category">What it tests</label>
            <select id="category" name="category" required defaultValue={question?.category ?? ""}>
              <option value="" disabled>
                Pick one
              </option>
              {CHALLENGE_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {CATEGORY_LABELS[category]}
                </option>
              ))}
            </select>
          </div>
          <div className={studio.field}>
            <label htmlFor="source">Source page</label>
            <select id="source" name="source" defaultValue={currentSource}>
              <option value="">No source page</option>
              {SOURCE_TYPES.map((type) => (
                <optgroup key={type} label={`${SOURCE_LABELS[type]} pages`}>
                  {sources
                    .filter((source) => source.type === type)
                    .map((source) => (
                      <option key={source.id} value={`${type}:${source.id}`}>
                        {source.title}
                        {source.published ? "" : " (not published)"}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div className={studio.field}>
            <label htmlFor="topic">Topic</label>
            <input
              id="topic"
              type="text"
              name="topic"
              list={topicsId}
              required
              maxLength={60}
              className={styles.mono}
              defaultValue={question?.topic ?? ""}
            />
            <datalist id={topicsId}>
              {topics.map((topic) => (
                <option key={topic} value={topic} />
              ))}
            </datalist>
            <p className={studio.help}>The subject, shared by all pages about it, e.g. skanderbeg. Keeps one quiz from asking about it too often.</p>
          </div>
          <div className={studio.field}>
            <label htmlFor="fact_key">Fact key</label>
            <input
              id="fact_key"
              type="text"
              name="fact_key"
              maxLength={120}
              className={styles.mono}
              defaultValue={question?.fact_key ?? ""}
              placeholder="Made from the topic if left empty"
            />
            <p className={studio.help}>The one fact it tests, e.g. skanderbeg:return-to-kruja. Two questions can&rsquo;t test the same fact.</p>
          </div>
          <div className={studio.field}>
            <label htmlFor="status">Status</label>
            <select id="status" name="status" defaultValue={status}>
              {(Object.keys(STATUS_LABELS) as QuestionStatus[]).map((value) => (
                <option key={value} value={value}>
                  {STATUS_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div className={`${studio.field} ${studio.checkboxField}`}>
            <input id="is_active" type="checkbox" name="is_active" defaultChecked={question?.is_active ?? true} />
            <label htmlFor="is_active">In the quiz (once approved)</label>
          </div>
        </div>

        <div className={studio.actions}>
          <SubmitButton className={`${studio.button} ${studio.buttonPrimary}`} pendingText="Saving…">
            {question ? "Save changes" : "Add question"}
          </SubmitButton>
        </div>
      </form>

      <div className={styles.aside}>
        <QuestionPreview question={text} options={options} correct={correct} explanation={explanation} difficulty={difficulty} />
        {aside}
      </div>
    </div>
  );
}
