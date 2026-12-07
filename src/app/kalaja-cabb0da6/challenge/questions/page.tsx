import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/dal";
import { getSourceRow, listQuestions, questionStats } from "@/lib/challenge/studio";
import {
  CHALLENGE_STUDIO,
  QUESTIONS_PER_PAGE,
  SOURCE_LABELS,
  SOURCE_TYPES,
  STATUS_LABELS,
  filtersQuery,
  readFilters,
} from "@/lib/challenge/studio-common";
import { setQuestionState } from "@/lib/challenge/studio-actions";
import {
  CHALLENGE_PERIODS,
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  PERIOD_LABELS,
  type AnswerLetter,
  type QuestionStatus,
} from "@/lib/challenge/types";
import BackLink from "@/components/BackLink/BackLink";
import SubmitButton from "@/components/SubmitButton/SubmitButton";
import { LevelTag, StatusTag } from "@/components/ChallengeStudio/Tags";
import studio from "../../studio.module.css";
import styles from "@/components/ChallengeStudio/ChallengeStudio.module.css";

export const metadata: Metadata = {
  title: "Challenge questions — Studio",
  robots: { index: false, follow: false },
};

const QUICK_STATUSES: { value: QuestionStatus | "all"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "review", label: "In review" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
];

/** Every question in the bank, searched and filtered, with quick approval for those in review. */
export default async function ChallengeQuestionsPage({ searchParams }: PageProps<"/kalaja-cabb0da6/challenge/questions">) {
  await requireUser();
  const params = await searchParams;
  const filters = readFilters(params);
  const notice = typeof params.notice === "string" ? params.notice : null;
  const error = typeof params.error === "string" ? params.error : null;

  const [{ items, count }, sourcePage] = await Promise.all([
    listQuestions(filters),
    filters.source ? getSourceRow(filters.source.type, filters.source.id) : Promise.resolve(null),
  ]);
  const stats = await questionStats(items.map((item) => item.id));
  const pages = Math.max(1, Math.ceil(count / QUESTIONS_PER_PAGE));
  const here = `${CHALLENGE_STUDIO}/questions${filtersQuery(filters)}`;
  const answer = (item: (typeof items)[number]) => item[`option_${item.correct_answer as AnswerLetter}`];

  return (
    <div className={studio.wrap}>
      <div className={studio.backRow}>
        <BackLink href={CHALLENGE_STUDIO} label="Question bank" />
      </div>
      <div className={studio.toolbar}>
        <h1 className={studio.title}>Questions</h1>
        <div className={studio.actions}>
          <Link href={`${CHALLENGE_STUDIO}/generate${filters.source ? `?source=${filters.source.type}:${filters.source.id}` : ""}`} className={studio.button}>
            Generate
          </Link>
          <Link
            href={`${CHALLENGE_STUDIO}/questions/new${filters.source ? `?source=${filters.source.type}:${filters.source.id}` : ""}`}
            className={`${studio.button} ${studio.buttonPrimary}`}
          >
            Write a question
          </Link>
        </div>
      </div>

      {notice && <div className={styles.notice}>{notice}</div>}
      {error && <div className={`${studio.error} ${styles.errorBox}`}>{error}</div>}

      <div className={studio.tabs} style={{ marginBottom: "var(--space-4)" }}>
        {QUICK_STATUSES.map(({ value, label }) => (
          <Link
            key={value}
            href={`${CHALLENGE_STUDIO}/questions${filtersQuery({ ...filters, status: value, page: 1 })}`}
            className={`${studio.tab} ${filters.status === value ? studio.tabActive : ""}`}
          >
            {label}
          </Link>
        ))}
      </div>

      <form className={styles.filters} role="search">
        <input type="hidden" name="status" value={filters.status === "all" ? "" : filters.status} />
        {filters.source && <input type="hidden" name="source" value={`${filters.source.type}:${filters.source.id}`} />}
        <label>
          Search
          <input type="search" name="q" defaultValue={filters.q} placeholder="Words in the question, answers, topic…" />
        </label>
        <label>
          Difficulty
          <select name="difficulty" defaultValue={filters.difficulty}>
            <option value="">Any</option>
            {DIFFICULTIES.map((level) => (
              <option key={level} value={level}>
                {DIFFICULTY_LABELS[level]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Period
          <select name="period" defaultValue={filters.period}>
            <option value="">Any</option>
            {CHALLENGE_PERIODS.map((period) => (
              <option key={period} value={period}>
                {PERIOD_LABELS[period]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Source
          <select name="type" defaultValue={filters.sourceType}>
            <option value="">Any</option>
            {SOURCE_TYPES.map((type) => (
              <option key={type} value={type}>
                {SOURCE_LABELS[type]} pages
              </option>
            ))}
            <option value="none">No page</option>
          </select>
        </label>
        <label>
          In the quiz
          <select name="active" defaultValue={filters.active}>
            <option value="">Either</option>
            <option value="yes">Yes</option>
            <option value="no">Taken out</option>
          </select>
        </label>
        <button type="submit" className={studio.button}>
          Filter
        </button>
      </form>

      {filters.source && (
        <p className={styles.chip}>
          From {SOURCE_LABELS[filters.source.type].toLowerCase()}: {sourcePage?.title ?? "a page that no longer exists"}
          <Link href={`${CHALLENGE_STUDIO}/questions${filtersQuery({ ...filters, source: null, page: 1 })}`} aria-label="Show questions from every page">
            ✕
          </Link>
        </p>
      )}

      <p className={styles.count}>
        {count.toLocaleString("en")} {count === 1 ? "question" : "questions"}
        {filters.status !== "all" ? ` · ${STATUS_LABELS[filters.status].toLowerCase()}` : ""}
      </p>

      {items.length === 0 ? (
        <p className={studio.empty}>No questions match.</p>
      ) : (
        <ul className={styles.rows}>
          {items.map((item) => {
            const played = stats.get(item.id);
            return (
              <li key={item.id} className={`${styles.row} ${styles[`level_${item.difficulty}`]}`}>
                <div className={styles.rowMain}>
                  <Link href={`${CHALLENGE_STUDIO}/questions/${item.id}`} className={styles.rowTitle}>
                    {item.question}
                  </Link>
                  <span className={styles.rowAnswer}>✓ {answer(item)}</span>
                  <div className={styles.meta}>
                    <LevelTag difficulty={item.difficulty} />
                    <StatusTag status={item.status} active={item.is_active} />
                    <span>{PERIOD_LABELS[item.historical_period]}</span>
                    {item.source_type && item.source_title ? (
                      <span>
                        {SOURCE_LABELS[item.source_type]}: {item.source_title}
                      </span>
                    ) : (
                      <span>No page</span>
                    )}
                    <span>{item.topic}</span>
                    {played && played.played > 0 && (
                      <span>
                        {Math.round((100 * played.correct) / played.played)}% right of {played.played}
                      </span>
                    )}
                  </div>
                </div>
                {item.status === "review" && (
                  <div className={styles.rowActions}>
                    <form action={setQuestionState}>
                      <input type="hidden" name="id" value={item.id} />
                      <input type="hidden" name="intent" value="approve" />
                      <input type="hidden" name="back" value={here} />
                      <SubmitButton className={`${studio.button} ${styles.small} ${styles.approve}`} pendingText="…">
                        Approve
                      </SubmitButton>
                    </form>
                    <form action={setQuestionState}>
                      <input type="hidden" name="id" value={item.id} />
                      <input type="hidden" name="intent" value="reject" />
                      <input type="hidden" name="back" value={here} />
                      <SubmitButton className={`${studio.button} ${styles.small}`} pendingText="…">
                        Reject
                      </SubmitButton>
                    </form>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {pages > 1 && (
        <nav className={styles.pager} aria-label="Pages">
          {filters.page > 1 ? (
            <Link href={`${CHALLENGE_STUDIO}/questions${filtersQuery({ ...filters, page: filters.page - 1 })}`} className={studio.button}>
              ← Newer
            </Link>
          ) : (
            <span />
          )}
          <span>
            Page {filters.page} of {pages}
          </span>
          {filters.page < pages ? (
            <Link href={`${CHALLENGE_STUDIO}/questions${filtersQuery({ ...filters, page: filters.page + 1 })}`} className={studio.button}>
              Older →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
