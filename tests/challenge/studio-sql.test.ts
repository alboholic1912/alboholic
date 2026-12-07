import { beforeAll, describe, expect, it } from "vitest";
import { asPublic, dailyStart, db, leaderboard, openChallengeDb, playThrough, results, sessionOf, start, submit, uuid } from "./harness";

/**
 * What the Studio relies on in supabase/challenge.sql: taking a result off the leaderboards, and
 * the two summaries it shows.
 */

beforeAll(openChallengeDb);

interface Summary {
  total: number;
  approved: number;
  live: number;
  inactive: number;
  review: number;
  rejected: number;
  grid: { period: string; difficulty: string; count: number }[];
  sources: Record<string, number>;
}

const summary = async () => (await db.query<{ r: Summary }>("select public.challenge_bank_summary() as r")).rows[0].r;

/** As the Studio removes a result: as an admin, through the table. */
const remove = (session: string) =>
  db.query(
    "update public.challenge_sessions set display_name = null, name_key = null, submitted_at = null, removed_at = now() where id = $1",
    [session],
  );

describe("taking a result off the leaderboards", () => {
  it("drops it from every board and frees the name", async () => {
    const visitor = uuid();
    const session = sessionOf(await dailyStart(visitor));
    await playThrough(session, visitor, 8);
    expect(await submit(session, visitor, "Rude Name")).toMatchObject({ submitted: true });
    expect((await leaderboard("daily")).entries.map((e) => e.name)).toContain("Rude Name");

    await remove(session);

    for (const board of ["daily", "weekly", "alltime"]) {
      expect((await leaderboard(board)).entries.map((e) => e.name)).not.toContain("Rude Name");
    }
    const other = uuid();
    const second = sessionOf(await start(other));
    await playThrough(second, other, 1);
    expect(await submit(second, other, "Rude Name")).toMatchObject({ submitted: true });
  });

  it("can't be put back on", async () => {
    const visitor = uuid();
    const session = sessionOf(await start(visitor));
    await playThrough(session, visitor, 5);
    await submit(session, visitor, "First Try");
    await remove(session);

    expect(await results(session, visitor)).toMatchObject({ submitted: false, can_submit: false, display_name: null });
    expect(await submit(session, visitor, "Second Try")).toEqual({ error: "removed" });
  });

  it("can't be marked submitted while removed", async () => {
    const visitor = uuid();
    const session = sessionOf(await start(visitor));
    await playThrough(session, visitor, 5);
    await submit(session, visitor, "Sneaky One");
    await expect(
      db.query("update public.challenge_sessions set removed_at = now() where id = $1", [session]),
    ).rejects.toThrow(/challenge_sessions_submitted_check/);
  });
});

describe("the bank summary", () => {
  it("counts by status and splits live questions by period and difficulty", async () => {
    const before = await summary();
    expect(before.total).toBe(80);
    expect(before.live).toBe(80);
    expect(before.sources).toEqual({ story: 80 });
    expect(before.grid.reduce((sum, cell) => sum + cell.count, 0)).toBe(80);
    expect(before.grid).toContainEqual({ period: "ancient", difficulty: "easy", count: 2 });

    await db.exec(`
      update public.challenge_questions set is_active = false where fact_key = 'subject-1:easy';
      update public.challenge_questions set status = 'review' where fact_key = 'subject-2:easy';
      update public.challenge_questions set status = 'rejected' where fact_key = 'subject-3:easy';
    `);
    const after = await summary();
    expect(after).toMatchObject({ total: 80, approved: 78, live: 77, inactive: 1, review: 1, rejected: 1 });
    expect(after.grid.reduce((sum, cell) => sum + cell.count, 0)).toBe(77);
    await db.exec(`
      update public.challenge_questions set is_active = true, status = 'approved'
      where fact_key in ('subject-1:easy', 'subject-2:easy', 'subject-3:easy');
    `);
  });

  it("shows nothing to a signed-in account that isn't an admin", async () => {
    await db.exec("set role authenticated");
    try {
      const r = (await db.query<{ r: Summary }>("select public.challenge_bank_summary() as r")).rows[0].r;
      expect(r).toMatchObject({ total: 0, grid: [] });
    } finally {
      await db.exec("reset role");
    }
  });
});

describe("question stats", () => {
  it("counts plays and right answers per question", async () => {
    const visitor = uuid();
    const session = sessionOf(await start(visitor));
    await playThrough(session, visitor, 10);
    const ids = (
      await db.query<{ question_id: string }>(
        "select question_id from public.challenge_session_questions where session_id = $1 order by position",
        [session],
      )
    ).rows.map((row) => row.question_id);

    const stats = (
      await db.query<{ question_id: string; played: number; correct: number }>(
        "select question_id, played::int, correct::int from public.challenge_question_stats($1)",
        [ids.slice(0, 3)],
      )
    ).rows;
    expect(stats).toHaveLength(3);
    for (const row of stats) {
      expect(row.played).toBeGreaterThanOrEqual(1);
      expect(row.correct).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("what the public key can reach", () => {
  it.each(["public.challenge_bank_summary()", "public.challenge_question_stats('{}')"])(
    "can't call %s",
    async (call) => {
      await expect(asPublic(call)).rejects.toThrow(/permission denied/);
    },
  );
});
