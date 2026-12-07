import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { duplicateOf, type BankEntry } from "@/lib/challenge/validate";
import {
  answer,
  dailyStart,
  db,
  leaderboard,
  openChallengeDb,
  question,
  quizRows,
  results,
  sessionOf,
  start,
  submit,
  uuid,
} from "./harness";

/**
 * The real first question bank, supabase/challenge_seed.sql, played through the engine: what it
 * holds, and that quizzes and Daily Challenges drawn from it keep their shape and their spread.
 */

const SEED_SQL = readFileSync(resolve(__dirname, "../../supabase/challenge_seed.sql"), "utf8");
const LEVEL_ORDER = ["easy", "easy", "easy", "medium", "medium", "medium", "hard", "hard", "master", "master"];

interface BankRow {
  id: string;
  question: string;
  options: string[];
  correct_answer: string;
  explanation: string;
  difficulty: string;
  historical_period: string;
  topic: string;
  fact_key: string;
  source_type: string | null;
  source_id: string | null;
}

let bank: BankRow[] = [];
const countBank = async () =>
  (await db.query<{ n: number }>("select count(*)::int as n from public.challenge_questions")).rows[0].n;

beforeAll(async () => {
  await openChallengeDb();
  // Only the seed's questions: drop the harness's small bank and its pages.
  await db.exec("delete from public.challenge_questions; delete from public.stories;");

  // The seed's source pages, as published pages (the seed checks they exist before inserting).
  const pages = [...SEED_SQL.matchAll(/\('(story|person|battle):[^']+', '(stories|people|battles)', '([^']+)'\)/g)];
  expect(pages.length).toBeGreaterThan(0);
  for (const [, , table, slug] of pages) {
    const label = table === "stories" ? "title" : "name";
    await db.query(`insert into public.${table} (slug, ${label}) values ($1, $1)`, [slug]);
  }

  await db.exec(SEED_SQL);
  const { rows } = await db.query<BankRow>(
    `select id, question, array[option_a, option_b, option_c, option_d] as options, correct_answer::text,
       explanation, difficulty, historical_period, topic, fact_key, source_type, source_id
     from public.challenge_questions`,
  );
  bank = rows;
});

const byId = () => new Map(bank.map((row) => [row.id, row]));

describe("the seeded bank", () => {
  it("holds every question the seed declares, all approved, active and linked to a page", async () => {
    const declared = Number(/-- (\d+) questions from \d+ pages\./.exec(SEED_SQL)?.[1]);
    expect(bank).toHaveLength(declared);
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from public.challenge_questions
       where status = 'approved' and is_active and source_id is not null and origin = 'generated'`,
    );
    expect(rows[0].n).toBe(declared);
  });

  it("is not stored twice when the seed is run again", async () => {
    const before = await countBank();
    await db.exec(SEED_SQL);
    expect(await countBank()).toBe(before);
  });

  it("has four different answers, one right answer and an explanation for every question", () => {
    for (const row of bank) {
      const folded = row.options.map((o) => o.trim().toLowerCase());
      expect(new Set(folded).size, row.question).toBe(4);
      expect(folded.every((o) => o.length > 0), row.question).toBe(true);
      expect(["a", "b", "c", "d"]).toContain(row.correct_answer);
      expect(row.explanation.length, row.question).toBeGreaterThan(20);
      expect(row.question.trim().endsWith("?"), row.question).toBe(true);
    }
  });

  it("puts the right answer in every position, not always the first", () => {
    const places = new Map<string, number>();
    for (const row of bank) places.set(row.correct_answer, (places.get(row.correct_answer) ?? 0) + 1);
    for (const letter of ["a", "b", "c", "d"]) expect(places.get(letter) ?? 0).toBeGreaterThan(bank.length / 8);
  });

  it("tests each fact once, with no two questions worded the same or nearly alike", () => {
    expect(new Set(bank.map((row) => row.fact_key)).size).toBe(bank.length);
    const seen: BankEntry[] = [];
    const clashes: string[] = [];
    for (const row of bank) {
      const clash = duplicateOf(row, seen);
      if (clash) clashes.push(`${row.question} → ${clash}`);
      seen.push({ id: row.id, question: row.question, fact_key: row.fact_key, status: "approved" });
    }
    expect(clashes).toEqual([]);
  });

  it("has enough of every difficulty for many different quizzes, over many periods", () => {
    const per = (key: keyof BankRow) => {
      const counts = new Map<string, number>();
      for (const row of bank) counts.set(String(row[key]), (counts.get(String(row[key])) ?? 0) + 1);
      return counts;
    };
    const levels = per("difficulty");
    expect([...levels.keys()].sort()).toEqual(["easy", "hard", "master", "medium"]);
    for (const n of levels.values()) expect(n).toBeGreaterThanOrEqual(30);
    expect(per("historical_period").size).toBeGreaterThanOrEqual(6);
    expect(per("topic").size).toBeGreaterThanOrEqual(20);
  });
});

describe("quizzes from the seeded bank", () => {
  const QUIZZES = 120;
  let quizzes: BankRow[][] = [];

  beforeAll(async () => {
    const lookup = byId();
    quizzes = [];
    for (let i = 0; i < QUIZZES; i++) {
      const rows = await quizRows(sessionOf(await start(uuid())));
      quizzes.push(rows.map((row) => lookup.get(row.id)!));
    }
  }, 120_000);

  it("always give 3 easy, 3 medium, 2 hard and 2 master, with no question twice", () => {
    for (const quiz of quizzes) {
      expect(quiz.map((row) => row.difficulty)).toEqual(LEVEL_ORDER);
      expect(new Set(quiz.map((row) => row.id)).size).toBe(10);
    }
  });

  it("never ask twice about one subject, and keep any period to two or three questions", () => {
    for (const quiz of quizzes) {
      expect(new Set(quiz.map((row) => row.topic)).size).toBe(10);
      const periods = new Map<string, number>();
      for (const row of quiz) periods.set(row.historical_period, (periods.get(row.historical_period) ?? 0) + 1);
      expect(Math.max(...periods.values())).toBeLessThanOrEqual(3);
      expect(periods.size).toBeGreaterThanOrEqual(4);
    }
  });

  it("mostly draw each question from a different page", () => {
    const pagesPerQuiz = quizzes.map((quiz) => new Set(quiz.map((row) => row.source_id)).size);
    const mean = pagesPerQuiz.reduce((a, b) => a + b, 0) / pagesPerQuiz.length;
    expect(mean).toBeGreaterThanOrEqual(9);
  });

  it("don't let Skanderbeg, or any subject, crowd in: one question a quiz at most", () => {
    for (const quiz of quizzes) {
      const skanderbeg = quiz.filter((row) => /skanderbeg/i.test(row.topic));
      expect(skanderbeg.length).toBeLessThanOrEqual(1);
    }
  });

  it("are random: quizzes differ, and together reach most of the bank", () => {
    const keys = new Set(quizzes.map((quiz) => quiz.map((row) => row.id).sort().join()));
    expect(keys.size).toBe(QUIZZES);
    const reached = new Set(quizzes.flat().map((row) => row.id));
    expect(reached.size / bank.length).toBeGreaterThan(0.6);
    // No question turns up in more than a fifth of quizzes.
    const uses = new Map<string, number>();
    for (const row of quizzes.flat()) uses.set(row.id, (uses.get(row.id) ?? 0) + 1);
    expect(Math.max(...uses.values())).toBeLessThanOrEqual(QUIZZES / 5);
  });

  it("show the same browser new questions quiz after quiz", async () => {
    const visitor = uuid();
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) seen.push(...(await quizRows(sessionOf(await start(visitor)))).map((row) => row.id));
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("shuffle the answers per quiz, so the right one moves", async () => {
    // Questions served in at least five quizzes so far: where their right answer landed each time.
    const { rows } = await db.query<{ places: number }>(
      `select count(distinct strpos(sq.option_order, q.correct_answer::text))::int as places
       from public.challenge_session_questions sq
       join public.challenge_questions q on q.id = sq.question_id
       group by sq.question_id
       having count(*) >= 5`,
    );
    expect(rows.length).toBeGreaterThan(10);
    expect(rows.filter((row) => row.places >= 2).length / rows.length).toBeGreaterThan(0.9);
  });
});

describe("a whole quiz on the seeded bank", () => {
  it("plays through, scores on the server, and goes on the leaderboard", async () => {
    const visitor = uuid();
    const session = sessionOf(await start(visitor, "203.0.113.200"));
    const rows = await quizRows(session);
    const lookup = byId();

    let expected = 0;
    for (const row of rows) {
      const state = await question(session, visitor);
      expect(state.state === "question" && state.question.text).toBe(lookup.get(row.id)!.question);
      expect(JSON.stringify(state)).not.toContain(lookup.get(row.id)!.explanation);
      const right = row.position % 3 !== 0;
      const outcome = await answer(session, visitor, row.position, right ? row.right : (row.right + 1) % 4);
      expect(outcome.is_correct).toBe(right);
      expect(outcome.correct_index).toBe(row.right);
      expect(outcome.explanation).toBe(lookup.get(row.id)!.explanation);
      expect(outcome.source?.slug).toBeTruthy();
      expected += outcome.points;
    }

    const final = await results(session, visitor);
    expect(final).toMatchObject({ correct_count: 7, accuracy: 70, score: expected, can_submit: true });
    expect(final.by_difficulty.reduce((n, d) => n + d.correct, 0)).toBe(7);

    const reply = await submit(session, visitor, "Seed Tester");
    expect(reply.submitted).toBe(true);
    const board = await leaderboard("alltime", visitor);
    expect(board.me).toMatchObject({ name: "Seed Tester", score: expected, correct: 7, is_me: true });
    expect(JSON.stringify(board)).not.toContain(visitor);
  });
});

describe("the Daily Challenge on the seeded bank", () => {
  it("is the same ten questions, in the same order, for everyone, with the usual spread", async () => {
    const first = await quizRows(sessionOf(await dailyStart(uuid(), "198.51.100.10")));
    const lookup = byId();
    for (let i = 0; i < 5; i++) {
      const other = await quizRows(sessionOf(await dailyStart(uuid(), `198.51.100.${20 + i}`)));
      expect(other.map((row) => row.id)).toEqual(first.map((row) => row.id));
    }
    expect(first.map((row) => row.difficulty)).toEqual(LEVEL_ORDER);
    expect(new Set(first.map((row) => row.topic)).size).toBe(10);
    expect(new Set(first.map((row) => lookup.get(row.id)!.historical_period)).size).toBeGreaterThanOrEqual(4);
  });

  it("chooses a different set on each of the next days", async () => {
    const days: string[][] = [];
    for (let offset = 1; offset <= 5; offset++) {
      await db.query("select public.challenge_daily_ensure(public.challenge_today() + $1::int)", [offset]);
      const { rows } = await db.query<{ id: string }>(
        "select question_id as id from public.challenge_daily_questions where day = public.challenge_today() + $1::int order by position",
        [offset],
      );
      expect(rows).toHaveLength(10);
      days.push(rows.map((row) => row.id));
    }
    const all = days.flat();
    expect(new Set(all).size).toBe(all.length);
  });
});
