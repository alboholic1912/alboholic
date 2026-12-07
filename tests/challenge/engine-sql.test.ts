import { beforeAll, describe, expect, it } from "vitest";
import type { AnswerOutcome } from "@/lib/challenge/quiz";
import {
  LEVELS,
  answer,
  asPublic,
  db,
  openChallengeDb,
  question,
  quizRows,
  results,
  sessionOf,
  setServedAgo,
  start,
  uuid,
} from "./harness";

/**
 * Plays quizzes through supabase/challenge.sql's public functions as the public key does: question
 * choice, timing, scoring, and what a visitor can and can't reach.
 */

beforeAll(openChallengeDb);

describe("starting a quiz", () => {
  it("sends question 1 of 10, easy, with four answers and the full time, and no right answer", async () => {
    const state = await start(uuid(), "203.0.113.7");
    expect(state.state).toBe("question");
    if (state.state !== "question") return;
    expect(state.position).toBe(1);
    expect(state.total).toBe(10);
    expect(state.question.difficulty).toBe("easy");
    expect(state.question.options).toHaveLength(4);
    expect(state.question.points).toBe(100);
    expect(state.question.remaining_ms).toBe(25_000);
    expect(JSON.stringify(state)).not.toMatch(/correct_answer|correct_index|is_correct|explanation/);
  });

  it("picks 3 easy, 3 medium, 2 hard and 2 master, easiest first, on ten subjects, at most two per period", async () => {
    for (let i = 0; i < 20; i++) {
      const rows = await quizRows(sessionOf(await start(uuid())));
      expect(rows.map((row) => row.difficulty)).toEqual([
        "easy", "easy", "easy", "medium", "medium", "medium", "hard", "hard", "master", "master",
      ]);
      expect(new Set(rows.map((row) => row.topic)).size).toBe(10);
      const perPeriod = new Map<string, number>();
      for (const row of rows) perPeriod.set(row.period, (perPeriod.get(row.period) ?? 0) + 1);
      expect(Math.max(...perPeriod.values())).toBeLessThanOrEqual(2);
    }
  });

  it("stores the address only scrambled", async () => {
    const state = await start(uuid(), "198.51.100.23");
    const { rows } = await db.query<{ ip_hash: string }>("select ip_hash from public.challenge_sessions where id = $1", [
      state.session,
    ]);
    expect(rows[0].ip_hash).toMatch(/^[0-9a-f]{20}$/);
    expect(rows[0].ip_hash).not.toContain("198");
  });

  it("doesn't repeat a question in a browser's first four quizzes", async () => {
    const visitor = uuid();
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) seen.push(...(await quizRows(sessionOf(await start(visitor)))).map((row) => row.id));
    expect(new Set(seen).size).toBe(40);
  });

  it("refuses a start without a browser code", async () => {
    expect((await start(null)).error).toBe("bad_request");
  });
});

describe("playing a quiz", () => {
  it("times, scores and reveals every answer, and finishes after the tenth", async () => {
    const visitor = uuid();
    const other = uuid();
    const session = sessionOf(await start(visitor));
    const rows = await quizRows(session);

    // A reload resumes the same question with the clock still running.
    await setServedAgo(session, 1, 10);
    const resumed = await question(session, visitor);
    expect(resumed.state === "question" && resumed.position).toBe(1);
    expect(resumed.state === "question" && resumed.question.remaining_ms).toBeLessThanOrEqual(15_000);

    // Nobody else can open or answer it; a question not yet shown can't be answered.
    expect((await question(session, other)).error).toBe("not_found");
    expect((await answer(session, other, 1, 0)).error).toBe("not_found");
    expect((await answer(session, visitor, 2, 0)).error).toBe("not_served");
    expect((await answer(session, visitor, 1, 4)).error).toBe("bad_request");
    expect((await results(session, visitor)).error).toBe("not_finished");

    let total = 0;
    for (const row of rows) {
      const state = await question(session, visitor);
      expect(state.state === "question" && state.position).toBe(row.position);

      if (row.position === 5) await setServedAgo(session, 5, 31);
      if (row.position === 6) await setServedAgo(session, 6, 28);

      let outcome: AnswerOutcome;
      if (row.position === 2) outcome = await answer(session, visitor, 2, (row.right + 1) % 4);
      else if (row.position === 4) outcome = await answer(session, visitor, 4, null);
      else outcome = await answer(session, visitor, row.position, row.right);

      expect(outcome.correct_index).toBe(row.right);
      expect(outcome.explanation).toMatch(/explanation/);
      expect(outcome.source).toEqual({
        type: "story",
        slug: expect.stringMatching(/^story-/),
        title: expect.any(String),
        image: null,
        tone: "stone",
        ai_image: true,
      });
      expect(outcome.finished).toBe(row.position === 10);

      switch (row.position) {
        case 1: // right after 10 s: base points and part of the bonus
          expect(outcome).toMatchObject({ is_correct: true, timed_out: false, points: 112 });
          break;
        case 2: // wrong
          expect(outcome).toMatchObject({ is_correct: false, timed_out: false, points: 0, chosen_index: (row.right + 1) % 4 });
          break;
        case 4: // time ran out in the browser
          expect(outcome).toMatchObject({ is_correct: false, timed_out: true, points: 0, chosen_index: null });
          break;
        case 5: // right, but after 31 s: too late, counts as no answer
          expect(outcome).toMatchObject({ is_correct: false, timed_out: true, points: 0 });
          break;
        case 6: // right at 28 s, within the grace: base points, no bonus
          expect(outcome).toMatchObject({ is_correct: true, points: 150 });
          break;
        default: {
          // right at once: base points plus the full fifth
          const base = { easy: 100, medium: 150, hard: 200, master: 300 }[row.difficulty]!;
          expect(outcome).toMatchObject({ is_correct: true, points: base * 1.2 });
        }
      }
      total += outcome.points;

      if (row.position === 3) {
        // A second answer changes nothing.
        expect(await answer(session, visitor, 3, (row.right + 2) % 4)).toEqual(outcome);
      }
    }

    expect((await question(session, visitor)).state).toBe("finished");

    const final = await results(session, visitor);
    expect(final.score).toBe(total);
    expect(final.correct_count).toBe(7);
    expect(final.accuracy).toBe(70);
    expect(final.max_score).toBe(2100);
    expect(final.questions).toHaveLength(10);
    expect(final.duration_ms).toBeGreaterThanOrEqual(31_000);
    expect(final.by_difficulty.map((d) => d.difficulty)).toEqual(LEVELS);
    expect(final.by_difficulty.reduce((sum, d) => sum + d.points, 0)).toBe(total);
    expect(final.questions[3]).toMatchObject({ timed_out: true, chosen_index: null, points: 0 });
    expect(await results(session, other)).toEqual({ error: "not_found" });

    // A finished quiz can't be answered again.
    const last = await answer(session, visitor, 10, 0);
    expect(last.points).toBe(final.questions[9].points);

    // "Explore the full story" is noted once.
    await asPublic("public.challenge_explore($1, $2, 3)", [session, visitor]);
    await asPublic("public.challenge_explore($1, $2, 3)", [session, visitor]);
    await asPublic("public.challenge_explore($1, $2, 3)", [session, other]);
    const { rows: explored } = await db.query<{ n: number }>(
      "select count(*)::int as n from public.challenge_session_questions where session_id = $1 and explored_at is not null",
      [session],
    );
    expect(explored[0].n).toBe(1);
  });
});

describe("what the public key can reach", () => {
  it("reads no table directly", async () => {
    await db.exec("set role anon");
    try {
      for (const table of ["challenge_questions", "challenge_sessions", "challenge_session_questions", "challenge_daily"]) {
        const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from public.${table}`);
        expect(rows[0].n).toBe(0);
      }
    } finally {
      await db.exec("reset role");
    }
  });

  it.each([
    "public.challenge_pick(null)",
    "public.challenge_serve(gen_random_uuid())",
    "public.challenge_reveal(gen_random_uuid(), 1)",
    "public.challenge_ip_hash('1.1.1.1')",
    "public.challenge_source(gen_random_uuid())",
  ])("can't call the helper %s", async (call) => {
    await expect(asPublic(call)).rejects.toThrow(/permission denied/);
  });
});

describe("limits", () => {
  it("lets one browser start 30 quizzes an hour, one address 60", async () => {
    const visitor = uuid();
    for (let i = 0; i < 30; i++) expect((await start(visitor, "192.0.2.50")).error).toBeUndefined();
    expect((await start(visitor, "192.0.2.50")).error).toBe("rate_limited");

    for (let i = 0; i < 30; i++) expect((await start(uuid(), "192.0.2.50")).error).toBeUndefined();
    expect((await start(uuid(), "192.0.2.50")).error).toBe("rate_limited");
    expect((await start(uuid(), "192.0.2.51")).state).toBe("question");
  });
});

describe("what gets served", () => {
  it("skips questions whose page is unpublished or that are inactive, and fills a short difficulty from the nearest", async () => {
    await db.exec(`
      update public.stories set status = 'review' where slug = 'story-1';
      update public.challenge_questions set is_active = false where difficulty = 'master';
    `);
    try {
      for (let i = 0; i < 15; i++) {
        const rows = await quizRows(sessionOf(await start(uuid())));
        expect(rows).toHaveLength(10);
        expect(rows.some((row) => row.topic === "subject-1")).toBe(false);
        // The two master places go to hard questions, which keep their real difficulty.
        expect(rows.map((row) => row.difficulty)).toEqual([
          "easy", "easy", "easy", "medium", "medium", "medium", "hard", "hard", "hard", "hard",
        ]);
      }
    } finally {
      await db.exec(`
        update public.stories set status = 'published' where slug = 'story-1';
        update public.challenge_questions set is_active = true where difficulty = 'master';
      `);
    }
  });

  it("says so when there are no questions at all", async () => {
    await db.exec("update public.challenge_questions set is_active = false");
    try {
      expect((await start(uuid())).error).toBe("no_questions");
    } finally {
      await db.exec("update public.challenge_questions set is_active = true");
    }
  });
});
