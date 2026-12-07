/**
 * ALBOHOLIC CHALLENGE: the checks a question passes before it goes into the bank, shared by the
 * Studio's editor, generator and import. They follow the rules in supabase/challenge.sql (which
 * has the last word) and scripts/challenge/build-seed.mjs.
 */

import {
  ANSWER_LETTERS,
  CHALLENGE_CATEGORIES,
  CHALLENGE_PERIODS,
  DIFFICULTIES,
  type AnswerLetter,
  type ChallengeCategory,
  type ChallengePeriod,
  type Difficulty,
  type QuestionSourceType,
  type QuestionStatus,
} from "./types";

/** A question as written: the right answer first among the four. */
export interface Candidate {
  question: string;
  /** Exactly four, the right one first. */
  answers: string[];
  explanation: string;
  difficulty: Difficulty;
  historical_period: ChallengePeriod;
  category: ChallengeCategory;
  topic: string;
  fact_key: string;
  /** Words copied from the source page that back the right answer. */
  evidence: string[];
}

/** A question already in the bank, as far as duplicates go. */
export interface BankEntry {
  id: string;
  question: string;
  fact_key: string;
  status: QuestionStatus;
}

export const TOPIC_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const FACT_PATTERN = /^[a-z0-9]+([:._-][a-z0-9]+)*$/;

/** Two questions this alike (shared words, ignoring small ones) are treated as the same question. */
export const NEAR_DUPLICATE = 0.7;

/** Lower case, straight quotes, plain dashes, single spaces: so a quote matches however it's typed. */
export function normalize(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/[“”„«»]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/** As the database's unique index compares wording: case, spaces and punctuation ignored. */
export function questionKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, " ")
    .trim();
}

const STOPWORDS = new Set(
  "a an the of in on at to by for from with and or was were is are did do does which who what whom whose when where why how this that these those it its his her their as into during after before about".split(
    " ",
  ),
);

export function wordBag(text: string): Set<string> {
  return new Set(
    normalize(text)
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(" ")
      .filter((word) => word && !STOPWORDS.has(word)),
  );
}

/** Shared words over all words, from 0 (nothing alike) to 1 (the same words). */
export function similarity(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared / (a.size + b.size - shared || 1);
}

/** "Skanderbeg's Return!" -> "skanderbeg-s-return", for topics and fact keys. */
export function slugify(text: string, max = 60): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/, "");
}

/** A fact key for a question that has none: its topic and the question's main words. */
export function suggestFactKey(topic: string, question: string): string {
  const words = [...wordBag(question)].slice(0, 6).join(" ");
  return `${topic}:${slugify(words, 60) || "fact"}`.slice(0, 120);
}

/** What is wrong with a question's fields, if anything; the database's own rules and a few more. */
export function checkFields(c: Candidate): string[] {
  const problems: string[] = [];
  const length = (text: unknown) => (typeof text === "string" ? text.trim().length : 0);

  if (length(c.question) < 10 || length(c.question) > 300) problems.push("The question must be 10–300 characters.");
  if (!Array.isArray(c.answers) || c.answers.length !== 4) {
    problems.push("A question needs exactly four answers.");
  } else {
    if (c.answers.some((answer) => length(answer) < 1 || length(answer) > 150)) {
      problems.push("Each answer must be 1–150 characters.");
    } else if (new Set(c.answers.map((answer) => normalize(answer))).size !== 4) {
      problems.push("Two answers read the same.");
    }
  }
  if (length(c.explanation) < 20 || length(c.explanation) > 800) problems.push("The explanation must be 20–800 characters.");
  if (!DIFFICULTIES.includes(c.difficulty)) problems.push("Pick a difficulty.");
  if (!CHALLENGE_PERIODS.includes(c.historical_period)) problems.push("Pick a historical period.");
  if (!CHALLENGE_CATEGORIES.includes(c.category)) problems.push("Pick a category.");
  if (!TOPIC_PATTERN.test(c.topic ?? "") || c.topic.length > 60) {
    problems.push("The topic must be lower-case words joined by hyphens, e.g. skanderbeg.");
  }
  if (!FACT_PATTERN.test(c.fact_key ?? "") || c.fact_key.length > 120) {
    problems.push("The fact key must be lower case, e.g. skanderbeg:return-to-kruja.");
  }
  return problems;
}

/** Evidence quotes that aren't on the page, word for word (case, quotes and spacing aside). */
export function missingEvidence(evidence: string[], pageText: string): string[] {
  const page = normalize(pageText);
  return evidence.filter((quote) => normalize(quote).length < 4 || !page.includes(normalize(quote)));
}

/**
 * Why a question can't join the bank beside the ones already there, or null if it can. A rejected
 * question still blocks the same wording (so it isn't suggested again) but frees its fact.
 * `ignore` is the question's own id when it is being edited.
 */
export function duplicateOf(c: Pick<Candidate, "question" | "fact_key">, bank: BankEntry[], ignore?: string): string | null {
  const key = questionKey(c.question);
  const bag = wordBag(c.question);
  for (const entry of bank) {
    if (entry.id === ignore) continue;
    if (questionKey(entry.question) === key) {
      return entry.status === "rejected"
        ? `The same question was rejected before: “${entry.question}”`
        : `The same question is already in the bank: “${entry.question}”`;
    }
    if (entry.status === "rejected") continue;
    if (entry.fact_key === c.fact_key) return `Another question already tests this fact (${c.fact_key}): “${entry.question}”`;
    const score = similarity(bag, wordBag(entry.question));
    if (score >= NEAR_DUPLICATE) {
      return `Reads almost like a question already in the bank (${Math.round(score * 100)}% alike): “${entry.question}”`;
    }
  }
  return null;
}

/** Puts the right answer in a random place, as option_a..option_d and its letter. */
export function placeAnswers(answers: string[], random: () => number = Math.random) {
  const [right, ...wrong] = answers.map((answer) => answer.trim());
  const slot = Math.floor(random() * 4);
  const options = [...wrong];
  options.splice(slot, 0, right);
  return {
    option_a: options[0],
    option_b: options[1],
    option_c: options[2],
    option_d: options[3],
    correct_answer: ANSWER_LETTERS[slot] as AnswerLetter,
  };
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

/** A source page as import files name it: "story:queen-teuta-the-illyrian-queen". */
export interface SourceRef {
  type: QuestionSourceType;
  slug: string;
}

export interface ImportItem {
  /** Where it was in the pasted text, for messages: "file 1, question 3". */
  where: string;
  source: SourceRef | null;
  candidate: Candidate;
}

export function parseSourceRef(value: unknown): SourceRef | null {
  if (typeof value !== "string") return null;
  const match = /^(story|person|battle):([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(value.trim());
  return match ? { type: match[1] as QuestionSourceType, slug: match[2] } : null;
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

/**
 * Reads pasted import text: one question file (as in scripts/challenge/questions/) or a list of
 * them. Each file has topic, period and source; each question fact, category, difficulty, q,
 * answers (the right one first), explanation and evidence.
 */
export function parseImport(raw: string): { items: ImportItem[]; errors: string[] } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { items: [], errors: ["That isn't valid JSON."] };
  }
  const files = Array.isArray(data) ? data : [data];
  const items: ImportItem[] = [];
  const errors: string[] = [];

  files.forEach((file, f) => {
    const name = files.length > 1 ? `File ${f + 1}` : "The file";
    if (!file || typeof file !== "object" || !Array.isArray((file as { questions?: unknown }).questions)) {
      errors.push(`${name} has no "questions" list.`);
      return;
    }
    const { topic, period, source, questions } = file as Record<string, unknown> & { questions: unknown[] };
    const ref = source === undefined || source === null || source === "" ? null : parseSourceRef(source);
    if (source && !ref) errors.push(`${name}: the source must look like story:slug, person:slug or battle:slug.`);

    questions.forEach((entry, i) => {
      const q = (entry ?? {}) as Record<string, unknown>;
      const where = `${files.length > 1 ? `File ${f + 1}, question` : "Question"} ${i + 1}`;
      const itemTopic = text(q.topic) || text(topic);
      const fact = text(q.fact) || text(q.fact_key);
      items.push({
        where,
        source: ref,
        candidate: {
          question: text(q.q) || text(q.question),
          answers: Array.isArray(q.answers) ? q.answers.map(text) : [],
          explanation: text(q.explanation),
          difficulty: text(q.difficulty) as Difficulty,
          historical_period: (text(q.period) || text(period)) as ChallengePeriod,
          category: text(q.category) as ChallengeCategory,
          topic: itemTopic,
          fact_key: fact && !fact.includes(":") && itemTopic ? `${itemTopic}:${fact}` : fact,
          evidence: (Array.isArray(q.evidence) ? q.evidence : q.evidence ? [q.evidence] : []).map(text),
        },
      });
    });
  });
  return { items, errors };
}
