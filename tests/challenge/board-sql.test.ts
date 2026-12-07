import { beforeAll, describe, expect, it } from "vitest";
import {
  asPublic,
  db,
  leaderboard,
  openChallengeDb,
  overview,
  playThrough,
  results,
  sessionOf,
  start,
  submit,
  uuid,
} from "./harness";

/**
 * The leaderboards in supabase/challenge.sql, played through the public functions as the public
 * key does.
 */

beforeAll(openChallengeDb);

async function finishedQuiz(visitor: string, right: number): Promise<string> {
  const session = sessionOf(await start(visitor));
  await playThrough(session, visitor, right);
  return session;
}

async function finishedFrom(ip: string, visitor: string, right: number): Promise<string> {
  const session = sessionOf(await start(visitor, ip));
  await playThrough(session, visitor, right);
  return session;
}

describe("putting a result on the leaderboard", () => {
  it("takes a finished quiz once, under a tidied name, with the database's own score", async () => {
    const visitor = uuid();
    const session = sessionOf(await start(visitor));
    expect((await submit(session, visitor, "Arbën")).error).toBe("not_finished");
    await playThrough(session, visitor, 8);

    expect((await submit(session, uuid(), "Arbën")).error).toBe("not_found");

    const reply = await submit(session, visitor, "  Arbën \n  K.  ");
    expect(reply).toMatchObject({ session, submitted: true, display_name: "Arbën K." });
    expect(reply.placement).toEqual({ weekly: expect.any(Number), alltime: expect.any(Number) });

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

  it("puts at most 30 results a day on the board from one network", async () => {
    for (let i = 0; i < 30; i++) {
      const visitor = uuid();
      const session = await finishedFrom("203.0.113.99", visitor, 2);
      expect((await submit(session, visitor, `Class ${i + 1}`)).submitted).toBe(true);
    }
    const visitor = uuid();
    const session = await finishedFrom("203.0.113.99", visitor, 2);
    expect((await submit(session, visitor, "Class Late")).error).toBe("rate_limited");
    // Another network is unaffected.
    const elsewhere = uuid();
    expect((await submit(await finishedFrom("203.0.113.100", elsewhere, 2), elsewhere, "Elsewhere")).submitted).toBe(true);
  }, 60_000);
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
    expect(board).toMatchObject({ board: "alltime", since: null, players: 4 });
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

  it("refuses a board that doesn't exist", async () => {
    expect((await leaderboard("monthly")).error).toBe("bad_request");
    expect((await leaderboard("daily")).error).toBe("bad_request");
  });
});

describe("the front page", () => {
  it("gives only how many quizzes have been finished", async () => {
    const before = (await overview(null)).quizzes_played;
    await finishedQuiz(uuid(), 5);
    await start(uuid());
    const after = await overview(uuid());
    expect(Object.keys(after)).toEqual(["quizzes_played"]);
    expect(after.quizzes_played).toBe(before + 1);
  });
});

describe("what the public key can reach", () => {
  it.each([
    "public.challenge_choose('{}')",
    "public.challenge_board_rows('alltime')",
    "public.challenge_placement(gen_random_uuid())",
    "public.challenge_rate_limited(gen_random_uuid(), null)",
    "public.challenge_name_key('x')",
  ])("can't call the helper %s", async (call) => {
    await expect(asPublic(call)).rejects.toThrow(/permission denied/);
  });
});
