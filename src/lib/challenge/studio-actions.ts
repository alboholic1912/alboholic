"use server";

import { redirect, unstable_rethrow } from "next/navigation";
import { generateStructuredContent } from "@/lib/ai/generate";
import { getAiModel } from "@/lib/ai/models";
import { logUsage } from "@/lib/ai/usage";
import { requireUser } from "@/lib/supabase/dal";
import { createClient } from "@/lib/supabase/server";
import { sourceText } from "./source-text";
import { bankEntries, findSourceBySlug, getSourceRow, listTopics } from "./studio";
import {
  BOARD_STUDIO,
  CHALLENGE_STUDIO,
  SOURCE_LABELS,
  isDifficulty,
  isPeriod,
  isStatus,
  isUuid,
  parseSource,
} from "./studio-common";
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
} from "./types";
import {
  checkFields,
  duplicateOf,
  missingEvidence,
  parseImport,
  placeAnswers,
  slugify,
  suggestFactKey,
  type BankEntry,
  type Candidate,
} from "./validate";

/**
 * The Studio's changes to the ALBOHOLIC CHALLENGE: writing, checking, generating and importing
 * questions, approving them, and taking results off the leaderboards. Every action checks the
 * admin first; the database's policies check again.
 */

export interface FormState {
  error?: string;
  /** Several problems at once, e.g. from an import. */
  problems?: string[];
}

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** Postgres error codes the Studio explains. */
const UNIQUE = "23505";
const IN_USE = "23503";

/** Where to go back to: a Studio address only, never one from elsewhere. */
function backTo(form: FormData, fallback: string): string {
  const back = field(form, "back");
  return back.startsWith(`${CHALLENGE_STUDIO}`) || back.startsWith(BOARD_STUDIO) ? back : fallback;
}

function withMessage(url: string, key: "notice" | "error", message: string): string {
  const [path, query = ""] = url.split("?");
  const params = new URLSearchParams(query);
  params.delete("notice");
  params.delete("error");
  params.set(key, message);
  return `${path}?${params.toString()}`;
}

function sourceColumns(source: { type: QuestionSourceType; id: string } | null) {
  return {
    story_id: source?.type === "story" ? source.id : null,
    person_id: source?.type === "person" ? source.id : null,
    battle_id: source?.type === "battle" ? source.id : null,
  };
}

// ---------------------------------------------------------------------------
// One question: write, edit, approve, delete
// ---------------------------------------------------------------------------

/** Adds a question or saves changes to one, from the editor. */
export async function saveQuestion(_state: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const id = field(form, "id");
  if (id && !isUuid(id)) return { error: "Invalid request." };

  const letter = field(form, "correct_answer") as AnswerLetter;
  if (!ANSWER_LETTERS.includes(letter)) return { error: "Mark which answer is right." };
  const options = ANSWER_LETTERS.map((l) => field(form, `option_${l}`));
  const right = options[ANSWER_LETTERS.indexOf(letter)];

  const topic = slugify(field(form, "topic"));
  const question = field(form, "question");
  const candidate: Candidate = {
    question,
    answers: [right, ...options.filter((_, i) => ANSWER_LETTERS[i] !== letter)],
    explanation: field(form, "explanation"),
    difficulty: field(form, "difficulty") as Difficulty,
    historical_period: field(form, "historical_period") as ChallengePeriod,
    category: field(form, "category") as ChallengeCategory,
    topic,
    fact_key: field(form, "fact_key").toLowerCase() || (topic ? suggestFactKey(topic, question) : ""),
    evidence: [],
  };
  const status = field(form, "status");
  const sourceValue = field(form, "source");
  const source = sourceValue ? parseSource(sourceValue) : null;

  const problems = checkFields(candidate);
  if (!isStatus(status)) problems.push("Pick a status.");
  if (sourceValue && !source) problems.push("Pick the source page again.");
  if (problems.length) return { problems };

  try {
    if (source && !(await getSourceRow(source.type, source.id))) return { error: "That source page no longer exists." };
    const duplicate = duplicateOf(candidate, await bankEntries(), id || undefined);
    if (duplicate && status !== "rejected") return { error: duplicate };

    const row = {
      question: candidate.question,
      option_a: options[0],
      option_b: options[1],
      option_c: options[2],
      option_d: options[3],
      correct_answer: letter,
      explanation: candidate.explanation,
      difficulty: candidate.difficulty,
      historical_period: candidate.historical_period,
      category: candidate.category,
      topic: candidate.topic,
      fact_key: candidate.fact_key,
      ...sourceColumns(source),
      status,
      is_active: form.get("is_active") === "on",
    };

    const supabase = await createClient();
    const { data, error } = id
      ? await supabase.from("challenge_questions").update(row).eq("id", id).select("id").single()
      : await supabase.from("challenge_questions").insert({ ...row, origin: "manual" }).select("id").single();
    if (error) {
      if (error.code === UNIQUE) return { error: "A question with the same wording or the same fact key is already in the bank." };
      return { error: `Could not save: ${error.message}` };
    }
    redirect(`${CHALLENGE_STUDIO}/questions/${data.id}?notice=${encodeURIComponent(id ? "Saved." : "Question added.")}`);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[challenge] save question:", err);
    return { error: err instanceof Error ? err.message : "Something went wrong." };
  }
}

const STATE_CHANGES = {
  approve: { update: { status: "approved" }, notice: "Approved. It's in the quiz now." },
  reject: { update: { status: "rejected" }, notice: "Rejected." },
  review: { update: { status: "review" }, notice: "Back in review." },
  activate: { update: { is_active: true }, notice: "Back in the quiz." },
  deactivate: { update: { is_active: false }, notice: "Taken out of the quiz. It stays in the bank." },
} as const;

/** Approve, reject, put back in review, or take in and out of the quiz. */
export async function setQuestionState(form: FormData) {
  await requireUser();
  const id = field(form, "id");
  const intent = field(form, "intent") as keyof typeof STATE_CHANGES;
  const back = backTo(form, `${CHALLENGE_STUDIO}/questions/${id}`);
  if (!isUuid(id) || !(intent in STATE_CHANGES)) redirect(withMessage(back, "error", "Invalid request."));

  const supabase = await createClient();
  const { error } = await supabase.from("challenge_questions").update(STATE_CHANGES[intent].update).eq("id", id);
  if (error) {
    const message =
      error.code === UNIQUE
        ? "Another question already tests this fact. Change its fact key, or reject the other one, first."
        : `Could not save: ${error.message}`;
    redirect(withMessage(back, "error", message));
  }
  redirect(withMessage(back, "notice", STATE_CHANGES[intent].notice));
}

/** Deletes a question that has never been played; one that has can only be taken out of the quiz. */
export async function deleteQuestion(form: FormData) {
  await requireUser();
  const id = field(form, "id");
  if (!isUuid(id)) redirect(withMessage(`${CHALLENGE_STUDIO}/questions`, "error", "Invalid request."));

  const supabase = await createClient();
  const { error } = await supabase.from("challenge_questions").delete().eq("id", id);
  if (error) {
    const message =
      error.code === IN_USE
        ? "This question has been played, so it stays in the bank for those results. Take it out of the quiz instead."
        : `Could not delete: ${error.message}`;
    redirect(withMessage(`${CHALLENGE_STUDIO}/questions/${id}`, "error", message));
  }
  redirect(withMessage(backTo(form, `${CHALLENGE_STUDIO}/questions`), "notice", "Question deleted."));
}

// ---------------------------------------------------------------------------
// Generating questions from a page
// ---------------------------------------------------------------------------

interface Generated {
  topic: string;
  period: string;
  questions: {
    fact: string;
    category: string;
    difficulty: string;
    question: string;
    answers: string[];
    explanation: string;
    evidence: string[];
  }[];
}

const GENERATED_SCHEMA = {
  type: "object",
  properties: {
    topic: { type: "string" },
    period: { type: "string", enum: [...CHALLENGE_PERIODS] },
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          fact: { type: "string" },
          category: { type: "string", enum: [...CHALLENGE_CATEGORIES] },
          difficulty: { type: "string", enum: [...DIFFICULTIES] },
          question: { type: "string" },
          answers: { type: "array", items: { type: "string" } },
          explanation: { type: "string" },
          evidence: { type: "array", items: { type: "string" } },
        },
        required: ["fact", "category", "difficulty", "question", "answers", "explanation", "evidence"],
        additionalProperties: false,
      },
    },
  },
  required: ["topic", "period", "questions"],
  additionalProperties: false,
};

const GENERATOR_SYSTEM =
  "You write quiz questions for the Alboholic Challenge, a quiz about Albanian history on Alboholic. " +
  "Alboholic's own pages are the source of truth for this quiz, even where other sources disagree: every right " +
  "answer must be stated on the page you are given. Never use outside knowledge for a right answer, and never " +
  "invent a name, date, number or event. Wrong answers may be other real names, dates or places, but the page " +
  "must make clear they are wrong.";

function generatorInstruction({
  count,
  level,
  topics,
  asked,
  notes,
}: {
  count: number;
  level: Difficulty | null;
  topics: string[];
  asked: string[];
  notes: string;
}) {
  return [
    `Write ${count} new multiple-choice questions from the page above.`,
    "",
    "Rules:",
    "- Each question tests one clear fact from the page: who, what, when, where, why, or what followed. No two test the same fact.",
    "- The question must make sense on its own, without the page, and must not give its answer away.",
    "- answers: four, the right one first, then three wrong ones. Wrong answers are the same kind as the right one (names with names, years with nearby years, places with places), plausible to someone who hasn't read the page, clearly wrong according to it, and about as long as the right one. No 'all of the above', 'none of the above' or joke answers.",
    "- explanation: 1-3 sentences (20-800 characters) saying why the answer is right, with one more thing worth knowing from the page.",
    "- evidence: one or more short passages copied word for word from the page (at least four words each, exactly as written) that state the right answer.",
    "- difficulty: easy = a main fact anyone who read the page remembers; medium = an important detail; hard = a specific date, number or secondary name; master = a fine detail only a careful reader remembers." +
      (level ? ` Make every question ${level}.` : " Mix the levels, mostly easy and medium."),
    "- category: date, person, place, event, military, politics, culture or consequence.",
    "- fact: a short lower-case slug naming the fact, e.g. return-to-kruja.",
    `- topic: the subject in lower-case-hyphen form, shared by every page about it, e.g. skanderbeg.${
      topics.length ? ` Use one of these existing topics if it fits: ${topics.join(", ")}.` : ""
    }`,
    "- period: the historical period of the page's subject.",
    "Write in English.",
    ...(asked.length
      ? ["", "Already asked from this page; don't ask about these facts again:", ...asked.map((q) => `- ${q}`)]
      : []),
    ...(notes ? ["", `The editor adds: ${notes}`] : []),
  ].join("\n");
}

/**
 * Writes new questions from one page with the chosen AI model, checks every one (fields,
 * evidence on the page, duplicates in the bank) and stores those that pass for review. Runs only
 * when an admin asks; nothing is published until it is approved.
 */
export async function generateQuestions(_state: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const source = parseSource(field(form, "source"));
  const model = field(form, "model");
  const count = Math.min(10, Math.max(1, Number.parseInt(field(form, "count"), 10) || 6));
  const levelValue = field(form, "difficulty");
  const level = isDifficulty(levelValue) ? levelValue : null;
  const notes = field(form, "notes").slice(0, 500);
  if (!source) return { error: "Pick the page to write questions from." };
  if (!getAiModel(model)) return { error: "Pick a model." };

  let notice: string;
  try {
    const page = await getSourceRow(source.type, source.id);
    if (!page) return { error: "That page no longer exists." };
    if (!page.published) return { error: "Publish the page first: questions from unpublished pages are never shown." };
    const text = sourceText(source.type, page.row);

    const supabase = await createClient();
    const [bank, topics, asked] = await Promise.all([
      bankEntries(),
      listTopics(),
      supabase
        .from("challenge_questions")
        .select("question")
        .eq("source_id", source.id)
        .neq("status", "rejected")
        .then(({ data, error }) => {
          if (error) throw new Error(error.message);
          return (data ?? []).map((row) => row.question as string);
        }),
    ]);

    const { data, usage } = await generateStructuredContent<Generated>({
      model,
      system: GENERATOR_SYSTEM,
      typeInstruction: generatorInstruction({ count, level, topics: topics.slice(0, 300), asked, notes }),
      parts: [{ kind: "text", text: `--- ${SOURCE_LABELS[source.type]}: ${page.title} ---\n${text}` }],
      jsonSchema: GENERATED_SCHEMA,
    });
    await logUsage("challenge", usage);

    const topic = slugify(data.topic) || slugify(page.slug);
    const period = isPeriod(data.period) ? data.period : null;
    const pool: BankEntry[] = [...bank];
    const skipped: string[] = [];
    let added = 0;

    for (const generated of data.questions ?? []) {
      const candidate: Candidate = {
        question: generated.question?.trim() ?? "",
        answers: (generated.answers ?? []).map((answer) => answer.trim()),
        explanation: generated.explanation?.trim() ?? "",
        difficulty: generated.difficulty as Difficulty,
        historical_period: period as ChallengePeriod,
        category: generated.category as ChallengeCategory,
        topic,
        fact_key: `${topic}:${slugify(generated.fact ?? "") || "fact"}`.slice(0, 120),
        evidence: (generated.evidence ?? []).filter(Boolean),
      };
      const reason =
        checkFields(candidate)[0] ??
        (candidate.evidence.length === 0 || missingEvidence(candidate.evidence, text).length
          ? "its evidence isn't on the page word for word"
          : duplicateOf(candidate, pool));
      if (reason) {
        skipped.push(reason);
        continue;
      }

      const { error } = await supabase.from("challenge_questions").insert({
        question: candidate.question,
        ...placeAnswers(candidate.answers),
        explanation: candidate.explanation,
        difficulty: candidate.difficulty,
        historical_period: candidate.historical_period,
        category: candidate.category,
        topic: candidate.topic,
        fact_key: candidate.fact_key,
        ...sourceColumns(source),
        status: "review",
        origin: "generated",
      });
      if (error) {
        skipped.push(error.code === UNIQUE ? "already in the bank" : error.message);
        continue;
      }
      added += 1;
      pool.push({ id: `new-${added}`, question: candidate.question, fact_key: candidate.fact_key, status: "review" });
    }

    notice = summary(added, skipped, "for review");
  } catch (err) {
    unstable_rethrow(err);
    console.error("[challenge] generate questions:", err);
    return { error: err instanceof Error ? err.message : "Something went wrong." };
  }
  redirect(
    `${CHALLENGE_STUDIO}/questions?status=review&source=${source.type}:${source.id}&notice=${encodeURIComponent(notice)}`,
  );
}

/** "Added 4 questions for review. Skipped 2: 1 already in the bank; 1 …" */
function summary(added: number, skipped: string[], where: string): string {
  const head = `Added ${added} ${added === 1 ? "question" : "questions"} ${where}.`;
  if (skipped.length === 0) return head;
  const reasons = new Map<string, number>();
  for (const reason of skipped) {
    const short = reason.replace(/:\s*“.*$/, "").replace(/\s*\(\d+% alike\)/, "");
    reasons.set(short, (reasons.get(short) ?? 0) + 1);
  }
  const why = [...reasons].map(([reason, n]) => `${reason.replace(/\.$/, "")}${n > 1 ? ` (${n})` : ""}`).join("; ");
  return `${head} Skipped ${skipped.length}: ${why}.`;
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

/**
 * Adds questions pasted as JSON (the format of scripts/challenge/questions/). Everything is
 * checked first and nothing is added if any question has a problem, except that questions
 * already in the bank are skipped, so the same file can be imported again safely.
 */
export async function importQuestions(_state: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const raw = String(form.get("json") ?? "");
  const approve = form.get("approve") === "on";
  if (!raw.trim()) return { error: "Paste the questions first." };
  if (raw.length > 500_000) return { error: "That's too much at once. Import it in parts." };

  const { items, errors } = parseImport(raw);
  if (errors.length) return { problems: errors };
  if (items.length === 0) return { error: "No questions found." };
  if (items.length > 500) return { error: "Import at most 500 questions at a time." };

  let notice: string;
  try {
    // Each source page once.
    const pages = new Map<string, { id: string; type: QuestionSourceType; text: string } | null>();
    for (const item of items) {
      if (!item.source) continue;
      const key = `${item.source.type}:${item.source.slug}`;
      if (pages.has(key)) continue;
      const row = await findSourceBySlug(item.source.type, item.source.slug);
      pages.set(key, row ? { id: String(row.id), type: item.source.type, text: sourceText(item.source.type, row) } : null);
    }

    const pool = await bankEntries();
    const problems: string[] = [];
    const skipped: string[] = [];
    const ready: { candidate: Candidate; page: { id: string; type: QuestionSourceType } | null }[] = [];

    for (const { where, source, candidate } of items) {
      const page = source ? pages.get(`${source.type}:${source.slug}`) : null;
      const own = checkFields(candidate);
      if (source && !page) own.push(`The page ${source.type}:${source.slug} doesn't exist.`);
      if (page && candidate.evidence.length) {
        const missing = missingEvidence(candidate.evidence, page.text);
        if (missing.length) own.push(`Evidence not found on the page: “${missing[0]}”`);
      }
      if (own.length) {
        problems.push(`${where}: ${own.join(" ")}`);
        continue;
      }
      const duplicate = duplicateOf(candidate, pool);
      if (duplicate) {
        skipped.push(duplicate);
        continue;
      }
      ready.push({ candidate, page: page ? { id: page.id, type: page.type } : null });
      pool.push({ id: `import-${ready.length}`, question: candidate.question, fact_key: candidate.fact_key, status: "review" });
    }
    if (problems.length) return { problems };

    const supabase = await createClient();
    const rows = ready.map(({ candidate, page }) => ({
      question: candidate.question.trim(),
      ...placeAnswers(candidate.answers),
      explanation: candidate.explanation.trim(),
      difficulty: candidate.difficulty,
      historical_period: candidate.historical_period,
      category: candidate.category,
      topic: candidate.topic,
      fact_key: candidate.fact_key,
      ...sourceColumns(page),
      status: approve ? "approved" : "review",
      origin: "manual",
    }));
    if (rows.length) {
      const { error } = await supabase.from("challenge_questions").insert(rows);
      if (error) {
        return {
          error:
            error.code === UNIQUE
              ? "Some of these questions were added to the bank meanwhile. Nothing was imported; try again."
              : `Could not import: ${error.message}`,
        };
      }
    }
    notice = summary(rows.length, skipped, approve ? "to the quiz" : "for review");
  } catch (err) {
    unstable_rethrow(err);
    console.error("[challenge] import questions:", err);
    return { error: err instanceof Error ? err.message : "Something went wrong." };
  }
  redirect(`${CHALLENGE_STUDIO}/questions?status=${approve ? "approved" : "review"}&notice=${encodeURIComponent(notice)}`);
}

// ---------------------------------------------------------------------------
// Leaderboards
// ---------------------------------------------------------------------------

/** Takes a result off every leaderboard and clears its name, for good. */
export async function removeBoardEntry(form: FormData) {
  await requireUser();
  const id = field(form, "id");
  const back = backTo(form, BOARD_STUDIO);
  if (!isUuid(id)) redirect(withMessage(back, "error", "Invalid request."));

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("challenge_sessions")
    .update({ display_name: null, name_key: null, submitted_at: null, removed_at: new Date().toISOString() })
    .eq("id", id)
    .not("submitted_at", "is", null)
    .select("id");
  if (error) redirect(withMessage(back, "error", `Could not remove it: ${error.message}`));
  if (!data?.length) redirect(withMessage(back, "error", "That result is no longer on the leaderboards."));
  redirect(withMessage(back, "notice", "Removed from the leaderboards."));
}
