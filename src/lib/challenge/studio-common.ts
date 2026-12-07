/**
 * The Studio's ALBOHOLIC CHALLENGE addresses, labels and filter helpers: plain code that both the
 * server pages and the Studio's browser components use.
 */

import {
  CHALLENGE_PERIODS,
  DIFFICULTIES,
  type ChallengePeriod,
  type Difficulty,
  type QuestionSourceType,
  type QuestionStatus,
} from "./types";
import type { ContentType } from "@/lib/content/types";

export const CHALLENGE_STUDIO = "/kalaja-cabb0da6/challenge";
export const BOARD_STUDIO = "/kalaja-cabb0da6/leaderboard";
export const QUESTIONS_PER_PAGE = 50;
export const ENTRIES_PER_PAGE = 50;

export const SOURCE_TYPES: QuestionSourceType[] = ["story", "person", "battle"];
export const SOURCE_TABLES: Record<QuestionSourceType, ContentType> = { story: "stories", person: "people", battle: "battles" };
export const SOURCE_LABELS: Record<QuestionSourceType, string> = { story: "Story", person: "Person", battle: "Battle" };

export const STATUS_LABELS: Record<QuestionStatus, string> = { review: "In review", approved: "Approved", rejected: "Rejected" };

export function isSourceType(value: unknown): value is QuestionSourceType {
  return value === "story" || value === "person" || value === "battle";
}

export function isStatus(value: unknown): value is QuestionStatus {
  return value === "review" || value === "approved" || value === "rejected";
}

export function isDifficulty(value: unknown): value is Difficulty {
  return typeof value === "string" && (DIFFICULTIES as readonly string[]).includes(value);
}

export function isPeriod(value: unknown): value is ChallengePeriod {
  return typeof value === "string" && (CHALLENGE_PERIODS as readonly string[]).includes(value);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/** "story:<id>" -> { type, id }, as forms and links carry a source page. */
export function parseSource(value: unknown): { type: QuestionSourceType; id: string } | null {
  if (typeof value !== "string") return null;
  const [type, id] = value.split(":");
  return isSourceType(type) && isUuid(id) ? { type, id } : null;
}

export interface QuestionFilters {
  q: string;
  status: QuestionStatus | "all";
  difficulty: Difficulty | "";
  period: ChallengePeriod | "";
  sourceType: QuestionSourceType | "none" | "";
  source: { type: QuestionSourceType; id: string } | null;
  active: "yes" | "no" | "";
  page: number;
}

/** Reads the list's filters from the address bar, ignoring anything it doesn't know. */
export function readFilters(params: Record<string, string | string[] | undefined>): QuestionFilters {
  const one = (key: string) => {
    const value = params[key];
    return typeof value === "string" ? value : "";
  };
  const status = one("status");
  const sourceType = one("type");
  const active = one("active");
  const page = Number.parseInt(one("page"), 10);
  return {
    q: one("q").trim().slice(0, 100),
    status: isStatus(status) ? status : "all",
    difficulty: isDifficulty(one("difficulty")) ? (one("difficulty") as Difficulty) : "",
    period: isPeriod(one("period")) ? (one("period") as ChallengePeriod) : "",
    sourceType: isSourceType(sourceType) || sourceType === "none" ? sourceType : "",
    source: parseSource(one("source")),
    active: active === "yes" || active === "no" ? active : "",
    page: Number.isFinite(page) && page > 1 ? page : 1,
  };
}

/** The filters as an address, for links that keep them. */
export function filtersQuery(filters: Partial<QuestionFilters>, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.status && filters.status !== "all") params.set("status", filters.status);
  if (filters.difficulty) params.set("difficulty", filters.difficulty);
  if (filters.period) params.set("period", filters.period);
  if (filters.sourceType) params.set("type", filters.sourceType);
  if (filters.source) params.set("source", `${filters.source.type}:${filters.source.id}`);
  if (filters.active) params.set("active", filters.active);
  if (filters.page && filters.page > 1) params.set("page", String(filters.page));
  for (const [key, value] of Object.entries(extra)) params.set(key, value);
  const query = params.toString();
  return query ? `?${query}` : "";
}

