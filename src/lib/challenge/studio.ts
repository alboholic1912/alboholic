import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { ChallengePeriod, Difficulty, QuestionRow, QuestionSourceType } from "./types";
import type { BankEntry } from "./validate";
import {
  ENTRIES_PER_PAGE,
  QUESTIONS_PER_PAGE,
  SOURCE_TABLES,
  SOURCE_TYPES,
  isUuid,
  type QuestionFilters,
} from "./studio-common";

const TITLE_FIELD: Record<QuestionSourceType, "title" | "name"> = { story: "title", person: "name", battle: "name" };

/**
 * What the Studio reads about the ALBOHOLIC CHALLENGE: the question bank, the pages it is written
 * from and the leaderboards. Read as the signed-in admin, through the tables' admin policies.
 */

// ---------------------------------------------------------------------------
// Source pages
// ---------------------------------------------------------------------------

export interface SourcePage {
  type: QuestionSourceType;
  id: string;
  slug: string;
  title: string;
  published: boolean;
  /** Questions from this page now in the quiz. */
  live: number;
  /** Questions from this page waiting for review. */
  review: number;
}

/** Every Story, Person and Battle, with how many questions each has. */
export async function listSourcePages(): Promise<SourcePage[]> {
  const supabase = await createClient();
  const [pages, counts] = await Promise.all([
    Promise.all(
      SOURCE_TYPES.map(async (type) => {
        const { data, error } = await supabase
          .from(SOURCE_TABLES[type])
          .select(`id, slug, status, ${TITLE_FIELD[type]}`)
          .order(TITLE_FIELD[type]);
        if (error) throw new Error(error.message);
        return (data ?? []).map((row) => {
          const record = row as unknown as Record<string, string>;
          return {
            type,
            id: record.id,
            slug: record.slug,
            title: record[TITLE_FIELD[type]] || record.slug,
            published: record.status === "published",
            live: 0,
            review: 0,
          } satisfies SourcePage;
        });
      }),
    ),
    supabase.from("challenge_questions").select("source_id, status, is_active").not("source_id", "is", null),
  ]);
  if (counts.error) throw new Error(counts.error.message);

  const byId = new Map(pages.flat().map((page) => [page.id, page]));
  for (const row of counts.data ?? []) {
    const page = byId.get(row.source_id as string);
    if (!page) continue;
    if (row.status === "approved" && row.is_active) page.live += 1;
    if (row.status === "review") page.review += 1;
  }
  return pages.flat();
}

/** One page's full row, for writing questions from it. */
export async function getSourceRow(type: QuestionSourceType, id: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from(SOURCE_TABLES[type]).select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const row = data as Record<string, unknown>;
  return {
    row,
    slug: String(row.slug),
    title: String(row[TITLE_FIELD[type]] || row.slug),
    published: row.status === "published",
  };
}

/** Pages by slug, for import files that name their source as story:slug. */
export async function findSourceBySlug(type: QuestionSourceType, slug: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from(SOURCE_TABLES[type]).select("*").eq("slug", slug).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Record<string, unknown> | null) ?? null;
}

// ---------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------

export interface QuestionItem extends QuestionRow {
  source_title: string | null;
  source_slug: string | null;
}

const WITH_SOURCE = "*, story:stories(title, slug), person:people(name, slug), battle:battles(name, slug)";

type Embedded = QuestionRow & {
  story: { title: string; slug: string } | null;
  person: { name: string; slug: string } | null;
  battle: { name: string; slug: string } | null;
};

function withSource({ story, person, battle, ...row }: Embedded): QuestionItem {
  return {
    ...row,
    source_title: story?.title ?? person?.name ?? battle?.name ?? null,
    source_slug: story?.slug ?? person?.slug ?? battle?.slug ?? null,
  };
}

/** Characters PostgREST's filter syntax gives meaning to, taken out of a search. */
const searchable = (q: string) => q.replace(/[,()*%\\:."']/g, " ").replace(/\s+/g, " ").trim();

export async function listQuestions(filters: QuestionFilters): Promise<{ items: QuestionItem[]; count: number }> {
  const supabase = await createClient();
  let query = supabase.from("challenge_questions").select(WITH_SOURCE, { count: "exact" });

  const q = searchable(filters.q);
  if (q) {
    const like = `*${q}*`;
    query = query.or(
      ["question", "option_a", "option_b", "option_c", "option_d", "explanation", "topic", "fact_key"]
        .map((column) => `${column}.ilike.${like}`)
        .join(","),
    );
  }
  if (filters.status !== "all") query = query.eq("status", filters.status);
  if (filters.difficulty) query = query.eq("difficulty", filters.difficulty);
  if (filters.period) query = query.eq("historical_period", filters.period);
  if (filters.sourceType === "none") query = query.is("source_type", null);
  else if (filters.sourceType) query = query.eq("source_type", filters.sourceType);
  if (filters.source) query = query.eq("source_id", filters.source.id);
  if (filters.active) query = query.eq("is_active", filters.active === "yes");

  const from = (filters.page - 1) * QUESTIONS_PER_PAGE;
  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .order("id")
    .range(from, from + QUESTIONS_PER_PAGE - 1);
  if (error) throw new Error(error.message);
  return { items: ((data ?? []) as Embedded[]).map(withSource), count: count ?? 0 };
}

export async function getQuestion(id: string): Promise<QuestionItem | null> {
  if (!isUuid(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from("challenge_questions").select(WITH_SOURCE).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? withSource(data as Embedded) : null;
}

export interface QuestionStats {
  played: number;
  correct: number;
}

/** How often each question has been answered, and answered right. */
export async function questionStats(ids: string[]): Promise<Map<string, QuestionStats>> {
  const stats = new Map<string, QuestionStats>();
  if (ids.length === 0) return stats;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("challenge_question_stats", { p_ids: ids });
  if (error) {
    console.error("[challenge] question stats:", error.message);
    return stats;
  }
  for (const row of (data ?? []) as { question_id: string; played: number; correct: number }[]) {
    stats.set(row.question_id, { played: Number(row.played), correct: Number(row.correct) });
  }
  return stats;
}

export interface BankSummary {
  total: number;
  approved: number;
  live: number;
  inactive: number;
  review: number;
  rejected: number;
  grid: { period: ChallengePeriod; difficulty: Difficulty; count: number }[];
  sources: Partial<Record<QuestionSourceType | "none", number>>;
}

export async function bankSummary(): Promise<BankSummary> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("challenge_bank_summary");
  if (error) throw new Error(error.message);
  return data as BankSummary;
}

/** Every question's wording and fact, to catch duplicates before saving. */
export async function bankEntries(): Promise<BankEntry[]> {
  const supabase = await createClient();
  const entries: BankEntry[] = [];
  // In pages: PostgREST returns at most 1000 rows at a time.
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("challenge_questions")
      .select("id, question, fact_key, status")
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    entries.push(...((data ?? []) as BankEntry[]));
    if (!data || data.length < 1000) return entries;
  }
}

/** The subjects already used, so new questions about the same subject share one. */
export async function listTopics(): Promise<string[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("challenge_questions").select("topic").order("topic").limit(5000);
  if (error) throw new Error(error.message);
  return [...new Set((data ?? []).map((row) => row.topic as string))];
}

// ---------------------------------------------------------------------------
// Leaderboards
// ---------------------------------------------------------------------------

export interface BoardEntry {
  id: string;
  mode: "standard" | "daily";
  day: string | null;
  display_name: string | null;
  score: number;
  correct_count: number;
  question_count: number;
  finished_at: string;
  submitted_at: string | null;
  removed_at: string | null;
}

/** Results put on the leaderboards, newest first, or those taken off them. */
export async function listBoardEntries({
  q,
  removed,
  page,
}: {
  q: string;
  removed: boolean;
  page: number;
}): Promise<{ entries: BoardEntry[]; count: number }> {
  const supabase = await createClient();
  const term = searchable(q);
  const from = (page - 1) * ENTRIES_PER_PAGE;
  const base = supabase
    .from("challenge_sessions")
    .select("id, mode, day, display_name, score, correct_count, question_count, finished_at, submitted_at, removed_at", {
      count: "exact",
    })
    .not(removed ? "removed_at" : "submitted_at", "is", null);
  const { data, error, count } = await (term && !removed ? base.ilike("display_name", `*${term}*`) : base)
    .order(removed ? "removed_at" : "submitted_at", { ascending: false })
    .range(from, from + ENTRIES_PER_PAGE - 1);
  if (error) throw new Error(error.message);
  return { entries: (data ?? []) as unknown as BoardEntry[], count: count ?? 0 };
}
