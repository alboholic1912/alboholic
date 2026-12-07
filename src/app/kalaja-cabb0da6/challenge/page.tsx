import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/dal";
import { bankSummary, listSourcePages } from "@/lib/challenge/studio";
import { CHALLENGE_STUDIO, SOURCE_LABELS, filtersQuery } from "@/lib/challenge/studio-common";
import { CHALLENGE_PERIODS, DIFFICULTIES, DIFFICULTY_LABELS, PERIOD_LABELS } from "@/lib/challenge/types";
import { QUIZ_MIX } from "@/lib/challenge/quiz";
import BackLink from "@/components/BackLink/BackLink";
import studio from "../studio.module.css";
import styles from "@/components/ChallengeStudio/ChallengeStudio.module.css";

export const metadata: Metadata = {
  title: "Challenge questions — Studio",
  robots: { index: false, follow: false },
};

/** The question bank at a glance: how big it is, where it is thin, and what to do next. */
export default async function ChallengeStudioPage({ searchParams }: PageProps<"/kalaja-cabb0da6/challenge">) {
  await requireUser();
  const { notice } = await searchParams;
  const [summary, pages] = await Promise.all([bankSummary(), listSourcePages()]);

  const cell = (period: string, difficulty: string) =>
    summary.grid.find((entry) => entry.period === period && entry.difficulty === difficulty)?.count ?? 0;
  const byPeriod = (period: string) => DIFFICULTIES.reduce((sum, level) => sum + cell(period, level), 0);
  const byLevel = (level: string) => CHALLENGE_PERIODS.reduce((sum, period) => sum + cell(period, level), 0);
  const uncovered = pages.filter((page) => page.published && page.live === 0 && page.review === 0);

  return (
    <div className={studio.wrap}>
      <div className={studio.backRow}>
        <BackLink href="/kalaja-cabb0da6" label="Studio" />
      </div>
      <p className={studio.eyebrow}>Alboholic Challenge</p>
      <div className={studio.toolbar}>
        <h1 className={studio.title}>Question bank</h1>
        <div className={studio.actions}>
          <Link href={`${CHALLENGE_STUDIO}/generate`} className={`${studio.button} ${studio.buttonPrimary}`}>
            Generate from a page
          </Link>
          <Link href={`${CHALLENGE_STUDIO}/questions/new`} className={studio.button}>
            Write a question
          </Link>
          <Link href={`${CHALLENGE_STUDIO}/import`} className={studio.button}>
            Import
          </Link>
        </div>
      </div>
      {typeof notice === "string" && <div className={styles.notice}>{notice}</div>}

      <div className={styles.stats}>
        <Link href={`${CHALLENGE_STUDIO}/questions${filtersQuery({ status: "approved", active: "yes" })}`} className={styles.stat}>
          <span className={styles.statValue}>{summary.live}</span>
          <span className={styles.statLabel}>In the quiz</span>
        </Link>
        <Link
          href={`${CHALLENGE_STUDIO}/questions${filtersQuery({ status: "review" })}`}
          className={`${styles.stat} ${summary.review ? styles.statHot : ""}`}
        >
          <span className={styles.statValue}>{summary.review}</span>
          <span className={styles.statLabel}>Waiting for review</span>
        </Link>
        <Link href={`${CHALLENGE_STUDIO}/questions${filtersQuery({ status: "approved", active: "no" })}`} className={styles.stat}>
          <span className={styles.statValue}>{summary.inactive}</span>
          <span className={styles.statLabel}>Taken out of the quiz</span>
        </Link>
        <Link href={`${CHALLENGE_STUDIO}/questions${filtersQuery({ status: "rejected" })}`} className={styles.stat}>
          <span className={styles.statValue}>{summary.rejected}</span>
          <span className={styles.statLabel}>Rejected</span>
        </Link>
        <Link href={`${CHALLENGE_STUDIO}/questions`} className={styles.stat}>
          <span className={styles.statValue}>{summary.total}</span>
          <span className={styles.statLabel}>In the bank</span>
        </Link>
      </div>

      <div className={styles.overview}>
        <section className={studio.panel} aria-labelledby="distribution">
          <div className={studio.panelHeader}>
            <h2 id="distribution" className={studio.sectionTitle}>
              In the quiz, by period and difficulty
            </h2>
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.grid}>
              <thead>
                <tr>
                  <th scope="col">Period</th>
                  {DIFFICULTIES.map((level) => (
                    <th key={level} scope="col">
                      {DIFFICULTY_LABELS[level]}
                    </th>
                  ))}
                  <th scope="col">All</th>
                </tr>
              </thead>
              <tbody>
                {CHALLENGE_PERIODS.map((period) => (
                  <tr key={period}>
                    <th scope="row">{PERIOD_LABELS[period]}</th>
                    {DIFFICULTIES.map((level) => {
                      const count = cell(period, level);
                      return (
                        <td key={level}>
                          {count ? (
                            <Link
                              href={`${CHALLENGE_STUDIO}/questions${filtersQuery({ status: "approved", active: "yes", period, difficulty: level })}`}
                            >
                              {count}
                            </Link>
                          ) : (
                            <span className={styles.zero}>0</span>
                          )}
                        </td>
                      );
                    })}
                    <td>
                      {byPeriod(period) ? (
                        <Link href={`${CHALLENGE_STUDIO}/questions${filtersQuery({ status: "approved", active: "yes", period })}`}>
                          {byPeriod(period)}
                        </Link>
                      ) : (
                        <span className={styles.zero}>0</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">All periods</th>
                  {DIFFICULTIES.map((level) => (
                    <td key={level} className={byLevel(level) < QUIZ_MIX[level] * 10 ? styles.low : undefined}>
                      {byLevel(level)}
                    </td>
                  ))}
                  <td>{summary.live}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className={studio.help} style={{ marginTop: "var(--space-3)" }}>
            Each quiz takes {QUIZ_MIX.easy} easy, {QUIZ_MIX.medium} medium, {QUIZ_MIX.hard} hard and {QUIZ_MIX.master} master
            questions. A level is marked when it has fewer than ten quizzes&rsquo; worth.
          </p>
        </section>

        <div className={styles.sideBySide}>
          <section className={studio.panel} aria-labelledby="by-source">
            <div className={studio.panelHeader}>
              <h2 id="by-source" className={studio.sectionTitle}>
                In the quiz, by source
              </h2>
            </div>
            <div className={studio.totalsList}>
              {(["story", "person", "battle"] as const).map((type) => (
                <div key={type} className={studio.totalsRow}>
                  <Link href={`${CHALLENGE_STUDIO}/questions${filtersQuery({ status: "approved", active: "yes", sourceType: type })}`}>
                    From {SOURCE_LABELS[type].toLowerCase()} pages
                  </Link>
                  <span className={studio.totalsValue}>{summary.sources[type] ?? 0}</span>
                </div>
              ))}
              <div className={studio.totalsRow}>
                <Link href={`${CHALLENGE_STUDIO}/questions${filtersQuery({ status: "approved", active: "yes", sourceType: "none" })}`}>
                  Without a page
                </Link>
                <span className={studio.totalsValue}>{summary.sources.none ?? 0}</span>
              </div>
            </div>
          </section>

          <section className={studio.panel} aria-labelledby="uncovered">
            <div className={studio.panelHeader}>
              <h2 id="uncovered" className={studio.sectionTitle}>
                Published pages with no questions
              </h2>
              <span className={studio.panelCount}>{uncovered.length}</span>
            </div>
            {uncovered.length === 0 ? (
              <p className={studio.help}>Every published page has questions.</p>
            ) : (
              <ul className={styles.pageList}>
                {uncovered.slice(0, 12).map((page) => (
                  <li key={page.id}>
                    <Link href={`${CHALLENGE_STUDIO}/generate?source=${page.type}:${page.id}`}>{page.title}</Link>
                    <span className={styles.kindTag}>{SOURCE_LABELS[page.type]}</span>
                  </li>
                ))}
                {uncovered.length > 12 && <li className={studio.help}>…and {uncovered.length - 12} more.</li>}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
