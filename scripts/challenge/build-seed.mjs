// Builds supabase/challenge_seed.sql, the first ALBOHOLIC CHALLENGE question bank, from the
// question files in scripts/challenge/questions/. Run from the project root:
//
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --env-file=.env.local scripts/challenge/build-seed.mjs
//
// It reads the live, published Stories, People and Battles (public key only) and refuses to
// build if any question fails a check:
//   * every field present and allowed (difficulty, period, category, topic and fact keys);
//   * four different answers, the right one first in the file (the build mixes the order);
//   * the source page exists and is published;
//   * every "evidence" quote appears word for word in that page, so each answer is backed by
//     what Alboholic itself says;
//   * no two questions share a fact_key or the same wording, and no two read nearly alike.
// Questions on the same subject with the same right answer are listed for a second look.
//
// The SQL it writes can be run in the Supabase SQL editor as often as needed: a question
// already in the bank (same wording or same fact) is skipped, never stored twice.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import {
  CHALLENGE_CATEGORIES,
  CHALLENGE_PERIODS,
  DIFFICULTIES,
  PERIOD_LABELS,
} from "../../src/lib/challenge/types.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const questionsDir = join(root, "scripts/challenge/questions");
const outFile = join(root, "supabase/challenge_seed.sql");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.error("Run with --env-file=.env.local (needs NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY).");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Published content, as one searchable text per page
// ---------------------------------------------------------------------------

async function published(table) {
  const res = await fetch(`${url}/rest/v1/${table}?select=*&status=eq.published`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`${table}: ${res.status} ${await res.text()}`);
  return res.json();
}

const records = (list, fields) => (list ?? []).map((item) => fields.map((f) => item[f] ?? "").join(" "));

function storyText(s) {
  return [s.title, s.excerpt, s.category, ...s.body].join("\n");
}

function personText(p) {
  return [
    p.name, p.role, p.era, p.category, p.birthplace, p.known_for, p.bio,
    ...records(p.facts, ["label", "value", "detail"]),
    ...records(p.significance, ["title", "text"]),
    ...records(p.timeline, ["date", "title", "text"]),
    ...records(p.related_people, ["name", "role"]),
    ...records(p.related_places, ["name", "kind"]),
  ].join("\n");
}

function battleText(b) {
  return [
    b.name, b.period, b.date, String(b.year), b.location, b.participants, b.summary, b.outcome,
    ...records(b.key_people, ["name", "role"]),
    ...records(b.details, ["label", "value"]),
  ].join("\n");
}

/** Lower case, straight quotes, plain dashes, single spaces: so a quote matches however it's typed. */
function normalize(text) {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/[“”„«»]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

const STOPWORDS = new Set(
  "a an the of in on at to by for from with and or was were is are did do does which who what whom whose when where why how this that these those it its his her their as into during after before about".split(
    " "
  )
);

function words(text) {
  return new Set(
    normalize(text)
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(" ")
      .filter((w) => w && !STOPWORDS.has(w))
  );
}

function similarity(a, b) {
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / (a.size + b.size - shared || 1);
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const FACT = /^[a-z0-9]+([:._-][a-z0-9]+)*$/;

function sqlText(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

/** The same question always gets the same answer order, so rebuilding changes nothing. */
function placeCorrect(question) {
  const [correct, ...wrong] = question.answers;
  const slot = createHash("sha256").update(question.fact).digest()[0] % 4;
  const options = [...wrong];
  options.splice(slot, 0, correct);
  return { options, letter: "abcd"[slot] };
}

async function main() {
  const [stories, people, battles] = await Promise.all([
    published("stories"),
    published("people"),
    published("battles"),
  ]);
  const pages = new Map();
  for (const s of stories) pages.set(`story:${s.slug}`, { table: "stories", text: normalize(storyText(s)) });
  for (const p of people) pages.set(`person:${p.slug}`, { table: "people", text: normalize(personText(p)) });
  for (const b of battles) pages.set(`battle:${b.slug}`, { table: "battles", text: normalize(battleText(b)) });

  const files = readdirSync(questionsDir).filter((f) => f.endsWith(".json")).sort();
  const questions = [];
  for (const file of files) {
    const data = JSON.parse(readFileSync(join(questionsDir, file), "utf8"));
    for (const [i, q] of data.questions.entries()) {
      questions.push({
        topic: data.topic,
        period: data.period,
        source: data.source,
        ...q,
        where: `${file} #${i + 1}`,
      });
    }
  }

  const errors = [];
  const fail = (q, message) => errors.push(`${q.where} (${q.fact ?? "no fact"}): ${message}`);

  for (const q of questions) {
    for (const field of ["fact", "topic", "period", "category", "difficulty", "source", "q", "answers", "explanation", "evidence"]) {
      if (q[field] === undefined || q[field] === "") fail(q, `missing ${field}`);
    }
    if (!DIFFICULTIES.includes(q.difficulty)) fail(q, `unknown difficulty "${q.difficulty}"`);
    if (!CHALLENGE_PERIODS.includes(q.period)) fail(q, `unknown period "${q.period}"`);
    if (!CHALLENGE_CATEGORIES.includes(q.category)) fail(q, `unknown category "${q.category}"`);
    if (!SLUG.test(q.topic ?? "") || q.topic.length > 60) fail(q, `bad topic "${q.topic}"`);
    if (!FACT.test(q.fact ?? "") || q.fact.length > 120) fail(q, `bad fact key "${q.fact}"`);
    if (typeof q.q !== "string" || q.q.trim().length < 10 || q.q.length > 300) fail(q, "question must be 10-300 characters");
    if (typeof q.explanation !== "string" || q.explanation.trim().length < 20 || q.explanation.length > 800)
      fail(q, "explanation must be 20-800 characters");

    if (!Array.isArray(q.answers) || q.answers.length !== 4) {
      fail(q, "needs exactly four answers");
    } else {
      if (q.answers.some((a) => typeof a !== "string" || !a.trim() || a.length > 150)) fail(q, "answers must be 1-150 characters");
      if (new Set(q.answers.map((a) => normalize(a))).size !== 4) fail(q, "two answers read the same");
    }

    const page = pages.get(q.source);
    if (!page) {
      fail(q, `source "${q.source}" is not a published page`);
    } else {
      for (const quote of [q.evidence].flat()) {
        if (typeof quote !== "string" || normalize(quote).length < 4) fail(q, "evidence quote too short");
        else if (!page.text.includes(normalize(quote))) fail(q, `evidence not found in ${q.source}: "${quote}"`);
      }
    }
  }

  // Duplicates: the same fact, the same wording, or nearly the same wording.
  const byFact = new Map();
  const byText = new Map();
  for (const q of questions) {
    if (byFact.has(q.fact)) fail(q, `fact key also used by ${byFact.get(q.fact).where}`);
    byFact.set(q.fact, q);
    const text = normalize(q.q).replace(/[\p{P}\s]+/gu, " ").trim();
    if (byText.has(text)) fail(q, `same question as ${byText.get(text).where}`);
    byText.set(text, q);
  }
  const bags = questions.map((q) => words(q.q));
  const review = [];
  for (let i = 0; i < questions.length; i++) {
    for (let j = i + 1; j < questions.length; j++) {
      const a = questions[i];
      const b = questions[j];
      const score = similarity(bags[i], bags[j]);
      if (score >= 0.7) fail(b, `reads almost like ${a.where} (${Math.round(score * 100)}% alike)`);
      if (a.topic === b.topic && normalize(a.answers[0]) === normalize(b.answers[0])) {
        review.push(`  ${a.where} / ${b.where}: same subject and right answer "${a.answers[0]}"`);
      }
    }
  }

  if (errors.length) {
    console.error(`${errors.length} problem(s):\n` + errors.map((e) => "  " + e).join("\n"));
    process.exit(1);
  }

  // ---------------------------------------------------------------------------
  // SQL
  // ---------------------------------------------------------------------------

  const sources = [...new Set(questions.map((q) => q.source))].sort();
  const lines = [
    "-- ALBOHOLIC CHALLENGE: the first question bank.",
    "-- Generated by scripts/challenge/build-seed.mjs from scripts/challenge/questions/. Don't edit by hand.",
    "-- Run in the Supabase SQL editor after supabase/challenge.sql. Safe to run more than once: a",
    "-- question already in the bank (same wording or same fact) is skipped.",
    `-- ${questions.length} questions from ${sources.length} pages.`,
    "",
    "begin;",
    "",
    "-- Stop before inserting anything if a source page has been renamed or removed since the build.",
    "do $$",
    "declare",
    "  v_missing text;",
    "begin",
    "  select string_agg(s.ref, ', ') into v_missing",
    "  from (values",
    sources
      .map((ref, i) => {
        const [type, slug] = ref.split(":");
        const table = { story: "stories", person: "people", battle: "battles" }[type];
        return `    (${sqlText(ref)}, ${sqlText(table)}, ${sqlText(slug)})${i < sources.length - 1 ? "," : ""}`;
      })
      .join("\n"),
    "  ) as s(ref, tbl, slug)",
    "  where (s.tbl = 'stories' and not exists (select 1 from public.stories where slug = s.slug))",
    "     or (s.tbl = 'people' and not exists (select 1 from public.people where slug = s.slug))",
    "     or (s.tbl = 'battles' and not exists (select 1 from public.battles where slug = s.slug));",
    "  if v_missing is not null then",
    "    raise exception 'Source pages not found: %', v_missing;",
    "  end if;",
    "end $$;",
    "",
  ];

  for (const q of questions) {
    const { options, letter } = placeCorrect(q);
    const [type, slug] = q.source.split(":");
    const sourceId = (table) =>
      type === { stories: "story", people: "person", battles: "battle" }[table]
        ? `(select id from public.${table} where slug = ${sqlText(slug)})`
        : "null";
    lines.push(
      "insert into public.challenge_questions (",
      "  question, option_a, option_b, option_c, option_d, correct_answer, explanation, difficulty,",
      "  historical_period, category, topic, fact_key, story_id, person_id, battle_id, status, origin",
      ") values (",
      `  ${sqlText(q.q.trim())},`,
      `  ${options.map((o) => sqlText(o.trim())).join(", ")},`,
      `  '${letter}',`,
      `  ${sqlText(q.explanation.trim())},`,
      `  '${q.difficulty}', '${q.period}', '${q.category}', ${sqlText(q.topic)}, ${sqlText(q.fact)},`,
      `  ${sourceId("stories")}, ${sourceId("people")}, ${sourceId("battles")}, 'approved', 'generated'`,
      ") on conflict do nothing;",
      ""
    );
  }

  lines.push(
    "commit;",
    "",
    "-- What is in the bank now, by period and difficulty.",
    "select historical_period, difficulty, count(*) as questions",
    "from public.challenge_questions",
    "where status = 'approved' and is_active",
    "group by rollup (historical_period, difficulty)",
    "order by historical_period nulls last, difficulty nulls last;",
    ""
  );
  writeFileSync(outFile, lines.join("\n"));

  // ---------------------------------------------------------------------------
  // Report
  // ---------------------------------------------------------------------------

  const count = (keyOf) => {
    const map = new Map();
    for (const q of questions) map.set(keyOf(q), (map.get(keyOf(q)) ?? 0) + 1);
    return map;
  };
  const byDifficulty = count((q) => q.difficulty);
  console.log(`${questions.length} questions from ${sources.length} pages -> supabase/challenge_seed.sql\n`);
  console.log("By difficulty: " + DIFFICULTIES.map((d) => `${d} ${byDifficulty.get(d) ?? 0}`).join(", "));
  console.log("\nBy period (easy/medium/hard/master):");
  for (const period of CHALLENGE_PERIODS) {
    const list = questions.filter((q) => q.period === period);
    if (!list.length) continue;
    const split = DIFFICULTIES.map((d) => list.filter((q) => q.difficulty === d).length).join("/");
    console.log(`  ${PERIOD_LABELS[period].padEnd(42)} ${String(list.length).padStart(3)}  ${split}`);
  }
  const byTopic = count((q) => q.topic);
  console.log("\nBy subject: " + [...byTopic].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`).join(", "));
  const byCategory = count((q) => q.category);
  console.log("By category: " + [...byCategory].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`).join(", "));
  const unused = [...pages.keys()].filter((ref) => !sources.includes(ref));
  if (unused.length) console.log(`\nPublished pages with no questions: ${unused.join(", ")}`);
  if (review.length) console.log(`\nSame subject and same right answer (check they test different facts):\n${review.join("\n")}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
