import { beforeAll, describe, expect, it } from "vitest";
import type { QuizState } from "@/lib/challenge/quiz";
import {
  LEVELS,
  asPublic,
  dailyStart,
  db,
  leaderboard,
  openChallengeDb,
  overview,
  playThrough,
  quizRows,
  results,
  sessionOf,
  start,
  submit,
  uuid,
} from "./harness";

/**
 * The Daily Challenge and the leaderboards in supabase/challenge.sql, played through the public
 * functions as the public key does.
 */

beforeAll(openChallengeDb);

const today = async () => (await db.query<{ d: string }>("select public.challenge_today()::text as d")).rows[0].d;

async function finishedQuiz(visitor: string, right: number): Promise<string> {
  const session = sessionOf(await start(visitor));
  await playThrough(session, visitor, right);
  return session;
}

async function finishedDaily(visitor: string, right: number, ip: string | null = null): Promise<string> {
  const session = sessionOf(await dailyStart(visitor, ip));
  await playThrough(session, visitor, right);
  return session;
}

describe("the Daily Challenge", () => {
  let yesterdays: string[] = [];

  beforeAll(async () => {
    // Yesterday's challenge: one question of each difficulty from subjects 1 to 10.
    const { rows } = await db.query<{ id: string }>(
      `select id from public.challenge_questions
       where topic in (select 'subject-' || k from generate_series(1, 10) k)
         and difficulty = (array['easy', 'medium', 'hard', 'master'])[1 + (substring(topic from 9)::int % 4)]
       order by topic`,
    );
    yesterdays = rows.map((row) => row.id);
    await db.query("insert into public.challenge_daily (day) values (public.challenge_today() - 1)");
    await db.query(
      `insert into public.challenge_daily_questions (day, position, question_id)
       select public.challenge_today() - 1, n, id from unnest($1::uuid[]) with ordinality as q (id, n)`,
      [yesterdays],
    );
  });

  it("chooses the day's questions once, avoiding recent days, the same for everyone in the same order", async () => {
    const before = await overview(uuid());
    expect(before.daily).toMatchObject({ day: await today(), total: null, players: 0, mine: null });

    const first = await dailyStart(uuid(), "198.51.100.1");
    const second = await dailyStart(uuid(), "198.51.100.2");
    expect(first).toMatchObject({ state: "question", mode: "daily", day: await today(), total: 10, position: 1 });

    const a = await quizRows(sessionOf(first));
    const b = await quizRows(sessionOf(second));
    expect(a.map((row) => row.id)).toEqual(b.map((row) => row.id));
    expect(a.map((row) => row.difficulty)).toEqual([
      "easy", "easy", "easy", "medium", "medium", "medium", "hard", "hard", "master", "master",
    ]);
    expect(new Set(a.map((row) => row.topic)).size).toBe(10);
    expect(a.some((row) => yesterdays.includes(row.id))).toBe(false);

    const { rows: stored } = await db.query<{ n: number }>(
      "select count(*)::int as n from public.challenge_daily_questions where day = public.challenge_today()",
    );
    expect(stored[0].n).toBe(10);
    expect((await overview(null)).daily.total).toBe(10);
  });

  it("is played once per browser: starting again resumes it, and a finished one stays finished", async () => {
    const visitor = uuid();
    const begun = await dailyStart(visitor);
    const again = await dailyStart(visitor);
    expect(again.session).toBe(begun.session);
    expect(again.state === "question" && again.position).toBe(1);

    expect((await overview(visitor)).daily.mine).toMatchObject({ session: begun.session, status: "playing", answered: 0 });

    const final = await playThrough(begun.session, visitor, 6);
    expect(final).toMatchObject({ mode: "daily", correct_count: 6, can_submit: true, placement: null });

    const after: QuizState = await dailyStart(visitor);
    expect(after).toMatchObject({ session: begun.session, state: "finished" });

    const { rows } = await db.query<{ n: number }>(
      "select count(*)::int as n from public.challenge_sessions where visitor_id = $1",
      [visitor],
    );
    expect(rows[0].n).toBe(1);

    const mine = (await overview(visitor)).daily;
    expect(mine.mine).toMatchObject({ status: "finished", correct_count: 6, score: final.score, submitted: false });
    expect(mine.players).toBeGreaterThanOrEqual(1);
  });

  it("starts at midnight in Tirana", async () => {
    const { daily } = await overview(null);
    const { rows } = await db.query<{ hour: number; minute: number; ahead: boolean }>(
      `select extract(hour from $1::timestamptz at time zone 'Europe/Tirane')::int as hour,
              extract(minute from $1::timestamptz at time zone 'Europe/Tirane')::int as minute,
              $1::timestamptz > now() and $1::timestamptz <= now() + interval '1 day' as ahead`,
      [daily.next_day],
    );
    expect(rows[0]).toEqual({ hour: 0, minute: 0, ahead: true });
  });

  it("is kept out of ordinary quizzes while the bank has other questions", async () => {
    const { rows } = await db.query<{ id: string }>(
      "select question_id as id from public.challenge_daily_questions where day = public.challenge_today()",
    );
    const daily = new Set(rows.map((row) => row.id));
    for (let i = 0; i < 5; i++) {
      const quiz = await quizRows(sessionOf(await start(uuid())));
      expect(quiz.map((row) => row.difficulty)).toEqual(LEVELS.flatMap((level, i) => Array(i < 2 ? 3 : 2).fill(level)));
      expect(quiz.some((row) => daily.has(row.id))).toBe(false);
    }
  });
});

describe("putting a result on the leaderboard", () => {
  it("takes a finished quiz once, under a tidied name, with the database's own score", async () => {
    const visitor = uuid();
    const session = sessionOf(await start(visitor));
    expect((await submit(session, visitor, "Arbën")).error).toBe("not_finished");
    await playThrough(session, visitor, 8);

    expect((await submit(session, uuid(), "Arbën")).error).toBe("not_found");

    const reply = await submit(session, visitor, "  Arbën \n  K.  ");
    expect(reply).toMatchObject({ session, submitted: true, display_name: "Arbën K." });
    expect(reply.placement.alltime).toBeGreaterThanOrEqual(1);
    expect(reply.placement.daily).toBeNull();

    // Again, under another name: nothing changes.
    expect((await submit(session, visitor, "Someone Else")).display_name).toBe("Arbën K.");

    const final = await results(session, visitor);
    expect(final).toMatchObject({ submitted: true, display_name: "Arbën K.", can_submit: false });
    expect(final.placement).toEqual(reply.placement);

    const { rows } = await db.query<{ score: number; name_key: string }>(
      "select score, name_key from public.challenge_sessions where id = $1",
      [session],
    );
    expect(rows[0]).toEqual({ score: final.score, name_key: "arbenk" });
  });

  it.each([
    ["A"],
    [""],
    ["   "],
    ["123"],
    ["..--__"],
    ["Ab<script>"],
    ["Ana@home"],
    ["Αλέξανδρος"],
    ["Аlboholic fan"],
    ["x".repeat(21)],
  ])("refuses the name %j", async (name) => {
    const visitor = uuid();
    const session = await finishedQuiz(visitor, 3);
    expect((await submit(session, visitor, name)).error).toBe("name_invalid");
  });

  it.each([["Alboholic"], ["ALB0H0LIC"], ["AIboholic Fan"], ["alboho1ic"], ["Admin"], ["The 0fficial"], ["Moderator Ana"], ["Staff"]])(
    "won't let %j pass for Alboholic",
    async (name) => {
      const visitor = uuid();
      const session = await finishedQuiz(visitor, 3);
      expect((await submit(session, visitor, name)).error).toBe("name_reserved");
    },
  );

  it.each([["Badminton Ana"], ["Çlirim"], ["O'Brien-Gjoni"], ["Dren_99"]])("accepts %j", async (name) => {
    const visitor = uuid();
    const session = await finishedQuiz(visitor, 3);
    expect((await submit(session, visitor, name)).display_name).toBe(name);
  });

  it("keeps a name to the browser that first used it", async () => {
    const owner = uuid();
    const other = uuid();
    expect((await submit(await finishedQuiz(owner, 5), owner, "Shqipe")).submitted).toBe(true);
    expect((await submit(await finishedQuiz(other, 5), other, "shqipë")).error).toBe("name_taken");
    expect((await submit(await finishedQuiz(other, 5), other, "S h q i p e")).error).toBe("name_taken");
    expect((await submit(await finishedQuiz(owner, 6), owner, "SHQIPE")).display_name).toBe("SHQIPE");
  });

  it("won't take a result more than a day old", async () => {
    const visitor = uuid();
    const session = await finishedQuiz(visitor, 5);
    await db.query("update public.challenge_sessions set finished_at = now() - interval '25 hours' where id = $1", [session]);
    expect((await results(session, visitor)).can_submit).toBe(false);
    expect((await submit(session, visitor, "Late Comer")).error).toBe("expired");
  });

  it("puts at most 10 Daily Challenge results a day on the board from one network", async () => {
    for (let i = 0; i < 10; i++) {
      const visitor = uuid();
      const session = await finishedDaily(visitor, 2, "203.0.113.99");
      expect((await submit(session, visitor, `Class ${i + 1}`)).submitted).toBe(true);
    }
    const visitor = uuid();
    const session = await finishedDaily(visitor, 2, "203.0.113.99");
    expect((await submit(session, visitor, "Class Eleven")).error).toBe("rate_limited");
    // Another network is unaffected.
    const elsewhere = uuid();
    expect((await submit(await finishedDaily(elsewhere, 2, "203.0.113.100"), elsewhere, "Elsewhere")).submitted).toBe(true);
  });
});

describe("the leaderboards", () => {
  beforeAll(async () => {
    // Start from empty boards: earlier tests in this file put results on them.
    await db.exec("update public.challenge_sessions set submitted_at = null, display_name = null, name_key = null");
  });

  it("list each browser once, by its best score and then its time, and give away no codes", async () => {
    const ana = uuid();
    const besa = uuid();
    const dren = uuid();
    const ermal = uuid();

    await submit(await finishedQuiz(ana, 6), ana, "Ana");
    const anaBest = await finishedQuiz(ana, 9);
    await submit(anaBest, ana, "Ana");
    await submit(await finishedQuiz(besa, 7), besa, "Besa");
    const drenSession = await finishedQuiz(dren, 7);
    await submit(drenSession, dren, "Dren");
    await submit(await finishedQuiz(ermal, 2), ermal, "Ermal");

    // Dren and Besa scored the same; Dren was quicker.
    const [besaScore] = (await db.query<{ score: number }>(
      "select score from public.challenge_sessions where visitor_id = $1 and submitted_at is not null",
      [besa],
    )).rows;
    await db.query("update public.challenge_sessions set score = $2, duration_ms = 30000 where id = $1", [drenSession, besaScore.score]);
    await db.query("update public.challenge_sessions set duration_ms = 60000 where visitor_id = $1", [besa]);

    const board = await leaderboard("alltime", besa);
    expect(board).toMatchObject({ board: "alltime", day: null, since: null, players: 4 });
    expect(board.entries.map((entry) => [entry.rank, entry.name, entry.is_me])).toEqual([
      [1, "Ana", false],
      [2, "Dren", false],
      [3, "Besa", true],
      [4, "Ermal", false],
    ]);
    expect(board.entries[0]).toMatchObject({ correct: 9, total: 10 });
    expect(board.me).toMatchObject({ rank: 3, name: "Besa", is_me: true });

    const text = JSON.stringify(board);
    for (const code of [ana, besa, dren, ermal, anaBest]) expect(text).not.toContain(code);
    expect(Object.keys(board.entries[0]).sort()).toEqual(
      ["correct", "duration_ms", "finished_at", "is_me", "name", "rank", "score", "total"].sort(),
    );

    // The top two only, with the visitor's own place still given.
    const top = await leaderboard("alltime", ermal, 2);
    expect(top.entries).toHaveLength(2);
    expect(top.me).toMatchObject({ rank: 4, name: "Ermal" });
  });

  it("count only this week's results on the weekly board", async () => {
    const old = uuid();
    const session = await finishedQuiz(old, 10);
    await submit(session, old, "Old Timer");
    await db.query(
      "update public.challenge_sessions set finished_at = public.challenge_week_start() - interval '1 minute' where id = $1",
      [session],
    );

    const weekly = await leaderboard("weekly", old);
    expect(weekly.since).toBeTruthy();
    expect(weekly.entries.some((entry) => entry.name === "Old Timer")).toBe(false);
    expect(weekly.me).toBeNull();
    expect((await leaderboard("alltime")).entries[0].name).toBe("Old Timer");
  });

  it("count only today's Daily Challenge on the daily board", async () => {
    const before = await leaderboard("daily");
    expect(before).toMatchObject({ board: "daily", day: await today(), players: 0, entries: [], me: null });

    const player = uuid();
    const session = await finishedDaily(player, 4);
    const reply = await submit(session, player, "Daily Dea");
    expect(reply.placement).toEqual({ daily: 1, weekly: expect.any(Number), alltime: expect.any(Number) });

    const daily = await leaderboard("daily", player);
    expect(daily.entries.map((entry) => entry.name)).toEqual(["Daily Dea"]);
    expect(daily.me).toMatchObject({ rank: 1, is_me: true });
  });

  it("refuses a board that doesn't exist", async () => {
    expect((await leaderboard("monthly")).error).toBe("bad_request");
  });
});

describe("what the public key can reach", () => {
  it.each([
    "public.challenge_choose('{}')",
    "public.challenge_daily_pick(current_date)",
    "public.challenge_daily_ensure(current_date)",
    "public.challenge_board_rows('alltime')",
    "public.challenge_placement(gen_random_uuid())",
    "public.challenge_rate_limited(gen_random_uuid(), null)",
    "public.challenge_name_key('x')",
  ])("can't call the helper %s", async (call) => {
    await expect(asPublic(call)).rejects.toThrow(/permission denied/);
  });
});
