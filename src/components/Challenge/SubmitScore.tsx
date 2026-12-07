"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { submitScore } from "@/lib/challenge/client";
import { NAME_MAX, NAME_MIN, type Placement, type QuizResults } from "@/lib/challenge/quiz";
import { readSavedName, saveName } from "@/lib/challenge/stats";
import { submitMessageFor } from "./messages";
import styles from "./SubmitScore.module.css";

/** "#3 in today's challenge · #12 this week · #40 all time" */
function placementParts(placement: Placement): string[] {
  const parts: string[] = [];
  if (placement.daily) parts.push(`#${placement.daily} in today’s challenge`);
  if (placement.weekly) parts.push(`#${placement.weekly} this week`);
  if (placement.alltime) parts.push(`#${placement.alltime} all time`);
  return parts;
}

/**
 * Puts a finished quiz on the leaderboard under a name the visitor chooses. No account: the name
 * stays with this browser, and the score is the one the database worked out.
 */
export default function SubmitScore({ results }: { results: QuizResults }) {
  const inputId = useId();
  const hintId = useId();
  const [name, setName] = useState(() => readSavedName());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [entry, setEntry] = useState<{ name: string; placement: Placement } | null>(() =>
    results.submitted && results.display_name && results.placement
      ? { name: results.display_name, placement: results.placement }
      : null,
  );

  const board = results.mode === "daily" ? "daily" : "weekly";

  if (entry) {
    const parts = placementParts(entry.placement);
    return (
      <section className={styles.panel} aria-labelledby={`${inputId}-done`}>
        <p id={`${inputId}-done`} className={styles.done}>
          On the leaderboard as <strong>{entry.name}</strong>
        </p>
        {parts.length > 0 && <p className={styles.places}>{parts.join(" · ")}</p>}
        <Link href={`/challenge/leaderboard?board=${board}`} className={styles.link}>
          See the leaderboard
        </Link>
      </section>
    );
  }

  if (!results.can_submit) return null;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const trimmed = name.trim();
    if (trimmed.length < NAME_MIN) {
      setError(`Your name needs at least ${NAME_MIN} characters.`);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const reply = await submitScore(results.session, trimmed);
      saveName(reply.display_name);
      setEntry({ name: reply.display_name, placement: reply.placement });
    } catch (failure) {
      setError(submitMessageFor(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby={`${inputId}-title`}>
      <h2 id={`${inputId}-title`} className={styles.title}>
        Put your score on the leaderboard
      </h2>
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <label htmlFor={inputId} className="visually-hidden">
          Your name on the leaderboard
        </label>
        <input
          id={inputId}
          className={styles.input}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Your name"
          maxLength={NAME_MAX}
          autoComplete="nickname"
          spellCheck={false}
          aria-describedby={hintId}
          aria-invalid={error ? true : undefined}
        />
        <button type="submit" className={styles.submit} disabled={pending} aria-busy={pending}>
          {pending ? "Adding…" : "Add my score"}
        </button>
      </form>
      {error ? (
        <p id={hintId} className={styles.error} role="alert">
          {error}
        </p>
      ) : (
        <p id={hintId} className={styles.hint}>
          Shown publicly with your score. No account needed; the name stays with this browser.
        </p>
      )}
    </section>
  );
}
