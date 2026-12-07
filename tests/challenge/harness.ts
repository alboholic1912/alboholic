import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import type {
  AnswerOutcome,
  Board,
  Leaderboard,
  Overview,
  QuizResults,
  QuizState,
  SubmitReply,
} from "@/lib/challenge/quiz";

/**
 * A real (in-process) Postgres with supabase/challenge.sql and a small question bank, and calls to
 * its public functions made as the public key makes them. Shared by the challenge SQL tests; each
 * test file gets its own database.
 */

const ROOT = resolve(__dirname, "../..");
const ANALYTICS_SQL = readFileSync(resolve(ROOT, "supabase/analytics.sql"), "utf8");
const CHALLENGE_SQL = readFileSync(resolve(ROOT, "supabase/challenge.sql"), "utf8");

/**
 * What Supabase and supabase/schema.sql provide: the public key's roles and default rights (it
 * may run any new function unless told otherwise), is_admin(), and the three content tables.
 */
const SUPABASE_STUBS = `
  create schema if not exists extensions;
  create role anon;
  create role authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create function public.is_admin() returns boolean language sql as 'select false';
  create table public.stories (
    id uuid primary key default gen_random_uuid(), slug text unique not null,
    title text not null default '', status text not null default 'published',
    image text, image_tone text not null default 'stone', ai_image boolean not null default true
  );
  create table public.people (
    id uuid primary key default gen_random_uuid(), slug text unique not null,
    name text not null default '', status text not null default 'published',
    image text, image_tone text not null default 'stone'
  );
  create table public.battles (
    id uuid primary key default gen_random_uuid(), slug text unique not null,
    name text not null default '', status text not null default 'published',
    image text, image_tone text not null default 'stone', ai_image boolean not null default true
  );
`;

/**
 * A small bank: 20 subjects, each with its own story and one question per difficulty, spread
 * over 10 periods (two subjects each). The right answer is always option a; quizzes shuffle it.
 */
const BANK = `
  insert into public.stories (slug, title) select 'story-' || k, 'Story ' || k from generate_series(1, 20) k;
  insert into public.challenge_questions (
    question, option_a, option_b, option_c, option_d, correct_answer, explanation,
    difficulty, historical_period, category, topic, fact_key, story_id, status, origin
  )
  select
    format('Test question %s about subject %s?', d.n, k),
    format('Right %s-%s', k, d.n), 'Wrong one', 'Wrong two', 'Wrong three', 'a',
    'An explanation long enough to pass the check.',
    d.level,
    (array['ancient', 'medieval', 'ottoman', 'renaissance', 'independence', 'wwi', 'interwar', 'wwii', 'kosovo', 'modern'])[1 + k % 10],
    'event', 'subject-' || k, 'subject-' || k || ':' || d.level,
    (select id from public.stories where slug = 'story-' || k),
    'approved', 'generated'
  from generate_series(1, 20) k
  cross join (values (1, 'easy'), (2, 'medium'), (3, 'hard'), (4, 'master')) as d (n, level);
`;

export const LEVELS = ["easy", "medium", "hard", "master"];

export let db: PGlite;
let n = 0;

export function uuid() {
  n += 1;
  return `00000000-0000-4000-8000-${n.toString().padStart(12, "0")}`;
}

/** Runs a function call with the public key's rights, as /api/challenge does. */
export async function asPublic<T>(sql: string, params: unknown[] = []): Promise<T> {
  await db.exec("set role anon");
  try {
    const result = await db.query<{ r: T }>(`select ${sql} as r`, params);
    return result.rows[0].r;
  } finally {
    await db.exec("reset role");
  }
}

export const start = (visitor: string | null, ip: string | null = null) =>
  asPublic<QuizState & { error?: string }>("public.challenge_start($1, $2)", [visitor, ip]);
export const question = (session: string, visitor: string) =>
  asPublic<QuizState & { error?: string }>("public.challenge_question($1, $2)", [session, visitor]);
export const answer = (session: string, visitor: string, position: number, choice: number | null) =>
  asPublic<AnswerOutcome & { error?: string }>("public.challenge_answer($1, $2, $3, $4)", [
    session,
    visitor,
    position,
    choice,
  ]);
export const results = (session: string, visitor: string) =>
  asPublic<QuizResults & { error?: string }>("public.challenge_results($1, $2)", [session, visitor]);

/** The quiz's questions in order, as the database holds them (not visible to visitors). */
export async function quizRows(session: string) {
  const result = await db.query<{ position: number; difficulty: string; topic: string; period: string; right: number; id: string }>(
    `select sq.position, q.difficulty, q.topic, q.historical_period as period, q.id,
       strpos(sq.option_order, q.correct_answer::text) - 1 as right
     from public.challenge_session_questions sq
     join public.challenge_questions q on q.id = sq.question_id
     where sq.session_id = $1 order by sq.position`,
    [session],
  );
  return result.rows;
}

export const setServedAgo = (session: string, position: number, seconds: number) =>
  db.query(
    `update public.challenge_session_questions set served_at = now() - make_interval(secs => $3)
     where session_id = $1 and position = $2`,
    [session, position, seconds],
  );

export function sessionOf(state: QuizState): string {
  return state.session;
}

export const dailyStart = (visitor: string | null, ip: string | null = null) =>
  asPublic<QuizState & { error?: string }>("public.challenge_daily_start($1, $2)", [visitor, ip]);
export const submit = (session: string, visitor: string, name: string | null) =>
  asPublic<SubmitReply & { error?: string }>("public.challenge_submit($1, $2, $3)", [session, visitor, name]);
export const leaderboard = (board: Board | string, visitor: string | null = null, limit = 50) =>
  asPublic<Leaderboard & { error?: string }>("public.challenge_leaderboard($1, $2, $3)", [board, visitor, limit]);
export const overview = (visitor: string | null) => asPublic<Overview>("public.challenge_overview($1)", [visitor]);

/** Answers every question still open in a quiz: the first `right` of the ten correctly, the rest wrongly. */
export async function playThrough(session: string, visitor: string, right = 10): Promise<QuizResults> {
  for (const row of await quizRows(session)) {
    await question(session, visitor);
    await answer(session, visitor, row.position, row.position <= right ? row.right : (row.right + 1) % 4);
  }
  return results(session, visitor);
}

/** Builds the database: what Supabase provides, analytics.sql, challenge.sql (twice, as it must be
 * safe to run again) and the bank. */
export async function openChallengeDb(): Promise<void> {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_STUBS);
  await db.exec(ANALYTICS_SQL);
  await db.exec(CHALLENGE_SQL);
  await db.exec(CHALLENGE_SQL);
  await db.exec(BANK);
}
