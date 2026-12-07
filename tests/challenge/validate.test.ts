import { describe, expect, it } from "vitest";
import { filtersQuery, parseSource, readFilters } from "@/lib/challenge/studio-common";
import {
  checkFields,
  duplicateOf,
  missingEvidence,
  parseImport,
  placeAnswers,
  questionKey,
  slugify,
  suggestFactKey,
  type BankEntry,
  type Candidate,
} from "@/lib/challenge/validate";

const good: Candidate = {
  question: "Teuta came to power as the widow of which Illyrian king?",
  answers: ["Agron", "Gentius", "Bardylis", "Pleuratus"],
  explanation: "Teuta was the wife of King Agron. When he died in 231 BC she took over the kingdom.",
  difficulty: "easy",
  historical_period: "ancient",
  category: "person",
  topic: "teuta",
  fact_key: "teuta:husband-agron",
  evidence: ["She was the wife of King Agron"],
};

const bank: BankEntry[] = [
  { id: "1", question: "Who governed the Ardiaean kingdom when Rome first crossed the Adriatic?", fact_key: "teuta:regent", status: "approved" },
  { id: "2", question: "Which fortress did Skanderbeg hold against three sieges?", fact_key: "skanderbeg:kruja", status: "rejected" },
];

describe("checkFields", () => {
  it("passes a good question", () => {
    expect(checkFields(good)).toEqual([]);
  });

  it.each<[string, Partial<Candidate>, RegExp]>([
    ["a short question", { question: "Who?" }, /10–300/],
    ["three answers", { answers: ["a", "b", "c"] }, /four answers/],
    ["answers that read the same", { answers: ["Agron", " agron ", "Bardylis", "Pleuratus"] }, /read the same/],
    ["a short explanation", { explanation: "Too short." }, /20–800/],
    ["an unknown difficulty", { difficulty: "legendary" as Candidate["difficulty"] }, /difficulty/],
    ["an unknown period", { historical_period: "future" as Candidate["historical_period"] }, /period/],
    ["an unknown category", { category: "trivia" as Candidate["category"] }, /category/],
    ["a topic with capitals", { topic: "Teuta" }, /topic/],
    ["a fact key with spaces", { fact_key: "teuta: husband" }, /fact key/],
  ])("catches %s", (_, change, problem) => {
    expect(checkFields({ ...good, ...change }).join(" ")).toMatch(problem);
  });
});

describe("missingEvidence", () => {
  const page = "Queen Teuta. She was the wife of King Agron, who built “the strongest” fleet.";

  it("finds quotes whatever their case, quotes and spacing", () => {
    expect(missingEvidence(["she was  the WIFE of king agron", 'built "the strongest" fleet'], page)).toEqual([]);
  });

  it("lists quotes that aren't on the page, and ones too short to mean anything", () => {
    expect(missingEvidence(["the wife of King Gentius", "Te"], page)).toEqual(["the wife of King Gentius", "Te"]);
  });
});

describe("duplicateOf", () => {
  it("lets a new question through", () => {
    expect(duplicateOf(good, bank)).toBeNull();
  });

  it("catches the same wording, however it is spaced or punctuated", () => {
    expect(duplicateOf({ question: "who governed the ardiaean kingdom, when Rome first crossed the Adriatic", fact_key: "x:y" }, bank)).toMatch(
      /already in the bank/,
    );
  });

  it("catches a rejected question's wording, but frees its fact", () => {
    expect(duplicateOf({ question: "Which fortress did Skanderbeg hold against three sieges?", fact_key: "new:fact" }, bank)).toMatch(
      /rejected before/,
    );
    expect(duplicateOf({ question: "In which town was Skanderbeg's headquarters?", fact_key: "skanderbeg:kruja" }, bank)).toBeNull();
  });

  it("catches the same fact", () => {
    expect(duplicateOf({ ...good, fact_key: "teuta:regent" }, bank)).toMatch(/tests this fact/);
  });

  it("catches a near copy", () => {
    expect(duplicateOf({ question: "Who governed the Ardiaean kingdom when Rome first crossed the Adriatic Sea?", fact_key: "a:b" }, bank)).toMatch(
      /almost like/,
    );
  });

  it("ignores the question being edited", () => {
    expect(duplicateOf({ question: bank[0].question, fact_key: "teuta:regent" }, bank, "1")).toBeNull();
  });
});

describe("helpers", () => {
  it("compares wording as the database does", () => {
    expect(questionKey("  Who led   the League of Prizren?! ")).toBe(questionKey("who led the league of prizren"));
  });

  it("makes slugs and fact keys", () => {
    expect(slugify("Skanderbeg’s Return to Krujë!")).toBe("skanderbeg-s-return-to-kruje");
    expect(suggestFactKey("teuta", "Teuta came to power as the widow of which Illyrian king?")).toMatch(/^teuta:[a-z0-9-]+$/);
  });

  it("puts the right answer where the letter says", () => {
    for (const roll of [0, 0.3, 0.6, 0.9]) {
      const placed = placeAnswers(good.answers, () => roll);
      expect(placed[`option_${placed.correct_answer}`]).toBe("Agron");
      expect(new Set([placed.option_a, placed.option_b, placed.option_c, placed.option_d])).toEqual(new Set(good.answers));
    }
  });
});

describe("parseImport", () => {
  const file = {
    topic: "teuta",
    period: "ancient",
    source: "story:queen-teuta",
    questions: [
      {
        fact: "teuta:husband-agron",
        category: "person",
        difficulty: "easy",
        q: good.question,
        answers: good.answers,
        explanation: good.explanation,
        evidence: "She was the wife of King Agron",
      },
      { fact: "regent", category: "event", difficulty: "medium", q: "Q?", answers: [], explanation: "", evidence: [] },
    ],
  };

  it("reads a question file, adding the topic to a short fact", () => {
    const { items, errors } = parseImport(JSON.stringify(file));
    expect(errors).toEqual([]);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ where: "Question 1", source: { type: "story", slug: "queen-teuta" } });
    expect(items[0].candidate).toEqual(good);
    expect(items[1].candidate.fact_key).toBe("teuta:regent");
  });

  it("reads a list of files", () => {
    const { items } = parseImport(JSON.stringify([file, { ...file, source: undefined }]));
    expect(items.map((item) => item.where)).toEqual(["File 1, question 1", "File 1, question 2", "File 2, question 1", "File 2, question 2"]);
    expect(items[2].source).toBeNull();
  });

  it("says what is wrong with the text itself", () => {
    expect(parseImport("{nope").errors).toEqual(["That isn't valid JSON."]);
    expect(parseImport("{}").errors[0]).toMatch(/no "questions" list/);
    expect(parseImport(JSON.stringify({ ...file, source: "page:x" })).errors[0]).toMatch(/story:slug/);
  });
});

describe("the list's filters", () => {
  const id = "0b6f6a3e-6a4f-4f6e-9a55-3b2c1d0e9f11";

  it("reads known filters and ignores the rest", () => {
    expect(
      readFilters({ q: " kruja ", status: "review", difficulty: "hard", period: "medieval", type: "battle", source: `story:${id}`, active: "no", page: "3" }),
    ).toEqual({
      q: "kruja",
      status: "review",
      difficulty: "hard",
      period: "medieval",
      sourceType: "battle",
      source: { type: "story", id },
      active: "no",
      page: 3,
    });
    expect(readFilters({ status: "drop table", difficulty: "x", source: "story:nope", page: "-2" })).toMatchObject({
      status: "all",
      difficulty: "",
      source: null,
      page: 1,
    });
  });

  it("writes them back as an address", () => {
    const filters = readFilters({ q: "kruja", status: "approved", page: "2" });
    expect(readFilters(Object.fromEntries(new URLSearchParams(filtersQuery(filters).slice(1))))).toEqual(filters);
    expect(filtersQuery(readFilters({}))).toBe("");
  });

  it("parses a source reference", () => {
    expect(parseSource(`person:${id}`)).toEqual({ type: "person", id });
    expect(parseSource(`place:${id}`)).toBeNull();
  });
});
