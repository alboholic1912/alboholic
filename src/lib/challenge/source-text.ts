/**
 * The words of a Story, Person or Battle page as one text: what the question generator reads,
 * and what every evidence quote must be found in. Matches scripts/challenge/build-seed.mjs.
 */

import type { BattleRow, PersonRow, StoryRow } from "@/lib/content/types";
import type { QuestionSourceType } from "./types";

type Records = Record<string, unknown>[] | null | undefined;

const records = (list: Records, fields: string[]) =>
  (list ?? []).map((item) => fields.map((field) => String(item[field] ?? "")).join(" "));

export function storyText(s: Pick<StoryRow, "title" | "excerpt" | "category" | "body">): string {
  return [s.title, s.excerpt, s.category, ...(s.body ?? [])].join("\n");
}

export function personText(p: PersonRow): string {
  return [
    p.name,
    p.role,
    p.era,
    p.category,
    p.birthplace,
    p.known_for,
    p.bio ?? "",
    ...records(p.facts as unknown as Records, ["label", "value", "detail"]),
    ...records(p.significance as unknown as Records, ["title", "text"]),
    ...records(p.timeline as unknown as Records, ["date", "title", "text"]),
    ...records(p.related_people as unknown as Records, ["name", "role"]),
    ...records(p.related_places as unknown as Records, ["name", "kind"]),
  ].join("\n");
}

export function battleText(b: BattleRow): string {
  return [
    b.name,
    b.period,
    b.date,
    String(b.year),
    b.location,
    b.participants,
    b.summary,
    b.outcome,
    ...records(b.key_people as unknown as Records, ["name", "role"]),
    ...records(b.details as unknown as Records, ["label", "value"]),
  ].join("\n");
}

export function sourceText(type: QuestionSourceType, row: unknown): string {
  switch (type) {
    case "story":
      return storyText(row as StoryRow);
    case "person":
      return personText(row as PersonRow);
    case "battle":
      return battleText(row as BattleRow);
  }
}
