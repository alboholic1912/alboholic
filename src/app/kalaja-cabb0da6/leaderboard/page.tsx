import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/dal";
import { listBoardEntries } from "@/lib/challenge/studio";
import { BOARD_STUDIO, ENTRIES_PER_PAGE } from "@/lib/challenge/studio-common";
import { removeBoardEntry } from "@/lib/challenge/studio-actions";
import BackLink from "@/components/BackLink/BackLink";
import ConfirmButton from "@/components/ChallengeStudio/ConfirmButton";
import studio from "../studio.module.css";
import styles from "@/components/ChallengeStudio/ChallengeStudio.module.css";

export const metadata: Metadata = {
  title: "Leaderboard — Studio",
  robots: { index: false, follow: false },
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Tirane" });

/** The names on the Challenge's leaderboards, newest first, and the button to take one off. */
export default async function LeaderboardStudioPage({ searchParams }: PageProps<"/kalaja-cabb0da6/leaderboard">) {
  await requireUser();
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const removed = one("view") === "removed";
  const q = one("q").trim().slice(0, 40);
  const page = Math.max(1, Number.parseInt(one("page"), 10) || 1);
  const { entries, count } = await listBoardEntries({ q, removed, page });
  const pages = Math.max(1, Math.ceil(count / ENTRIES_PER_PAGE));

  const link = (changes: Record<string, string | number | null>) => {
    const next = new URLSearchParams();
    const values = { view: removed ? "removed" : null, q: q || null, page: page > 1 ? page : null, ...changes };
    for (const [key, value] of Object.entries(values)) if (value !== null && value !== "" && value !== 1) next.set(key, String(value));
    const query = next.toString();
    return `${BOARD_STUDIO}${query ? `?${query}` : ""}`;
  };
  const here = link({});

  return (
    <div className={studio.wrap}>
      <div className={studio.backRow}>
        <BackLink href="/kalaja-cabb0da6" label="Studio" />
      </div>
      <p className={studio.eyebrow}>Alboholic Challenge</p>
      <div className={studio.toolbar}>
        <h1 className={studio.title}>Leaderboard</h1>
        <a href="/challenge/leaderboard" target="_blank" rel="noreferrer" className={studio.button}>
          Open the public board
        </a>
      </div>
      <p className={styles.lead}>
        Every name visitors have put on the leaderboards. Take off any that is offensive or pretends to be someone: the
        result leaves every board, its name is cleared, and it can&rsquo;t be put back on.
      </p>

      {typeof params.notice === "string" && <div className={styles.notice}>{params.notice}</div>}
      {typeof params.error === "string" && <div className={`${studio.error} ${styles.errorBox}`}>{params.error}</div>}

      <div className={studio.toolbar}>
        <div className={studio.tabs}>
          <Link href={link({ view: null, page: null })} className={`${studio.tab} ${removed ? "" : studio.tabActive}`}>
            On the boards
          </Link>
          <Link href={link({ view: "removed", q: null, page: null })} className={`${studio.tab} ${removed ? studio.tabActive : ""}`}>
            Taken off
          </Link>
        </div>
        {!removed && (
          <form className={styles.filters} role="search" style={{ marginBottom: 0 }}>
            <label>
              Name
              <input type="search" name="q" defaultValue={q} placeholder="Search names" />
            </label>
            <button type="submit" className={studio.button}>
              Search
            </button>
          </form>
        )}
      </div>

      <p className={styles.count}>
        {count.toLocaleString("en")} {count === 1 ? "result" : "results"}
      </p>

      {entries.length === 0 ? (
        <p className={studio.empty}>{removed ? "Nothing has been taken off." : q ? "No names match." : "No one is on the leaderboards yet."}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.entries}>
            <thead>
              <tr>
                <th scope="col">{removed ? "Result" : "Name"}</th>
                <th scope="col">Quiz</th>
                <th scope="col" className={styles.num}>
                  Score
                </th>
                <th scope="col" className={styles.num}>
                  Correct
                </th>
                <th scope="col">{removed ? "Taken off" : "Added"}</th>
                {!removed && <th scope="col" aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td className={styles.entryName}>{entry.display_name ?? "Name cleared"}</td>
                  <td>{entry.mode === "daily" && entry.day ? `Daily · ${entry.day}` : "Quiz"}</td>
                  <td className={styles.num}>{entry.score.toLocaleString("en")}</td>
                  <td className={styles.num}>
                    {entry.correct_count}/{entry.question_count}
                  </td>
                  <td>{when((removed ? entry.removed_at : entry.submitted_at) ?? entry.finished_at)}</td>
                  {!removed && (
                    <td>
                      <form action={removeBoardEntry}>
                        <input type="hidden" name="id" value={entry.id} />
                        <input type="hidden" name="back" value={here} />
                        <ConfirmButton
                          className={`${studio.button} ${studio.buttonDanger} ${styles.small}`}
                          pendingText="Removing…"
                          message={`Take “${entry.display_name}” off the leaderboards for good?`}
                        >
                          Remove
                        </ConfirmButton>
                      </form>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav className={styles.pager} aria-label="Pages">
          {page > 1 ? (
            <Link href={link({ page: page - 1 })} className={studio.button}>
              ← Newer
            </Link>
          ) : (
            <span />
          )}
          <span>
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link href={link({ page: page + 1 })} className={studio.button}>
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
