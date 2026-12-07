import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Studio's Challenge actions (src/lib/challenge/studio-actions.ts) with the database, the AI
 * and Next's redirects stood in for: what they check, what they store and what they say.
 */

const db = vi.hoisted(() => ({
  inserted: [] as Record<string, unknown>[][],
  updated: [] as { values: Record<string, unknown>; filters: [string, unknown][] }[],
  insertError: null as { code?: string; message: string } | null,
  updateError: null as { code?: string; message: string } | null,
  updateData: [{ id: "x" }] as unknown[] | null,
  selectData: [] as unknown[],
}));

function builder(kind: "select" | "insert" | "update" | "delete", values?: unknown) {
  const filters: [string, unknown][] = [];
  const chain: Record<string, unknown> = {};
  for (const name of ["eq", "neq", "not", "is", "order", "range", "ilike", "or"]) {
    chain[name] = (column: string, value: unknown) => {
      filters.push([`${name}:${column}`, value]);
      return chain;
    };
  }
  const result = () => {
    if (kind === "insert") {
      db.inserted.push([values].flat() as Record<string, unknown>[]);
      return { data: { id: "00000000-0000-4000-8000-000000000999" }, error: db.insertError };
    }
    if (kind === "update") {
      db.updated.push({ values: values as Record<string, unknown>, filters });
      return { data: db.updateData, error: db.updateError };
    }
    return { data: db.selectData, error: null };
  };
  chain.select = () => chain;
  chain.single = async () => result();
  chain.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(result()).then(resolve, reject);
  return chain;
}

vi.mock("@/lib/supabase/dal", () => ({ requireUser: vi.fn(async () => ({ id: "admin", email: null })) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({
      select: () => builder("select"),
      insert: (values: unknown) => builder("insert", values),
      update: (values: unknown) => builder("update", values),
      delete: () => builder("delete"),
    }),
  }),
}));
vi.mock("@/lib/ai/generate", () => ({ generateStructuredContent: vi.fn() }));
vi.mock("@/lib/ai/usage", () => ({ logUsage: vi.fn() }));
vi.mock("@/lib/challenge/studio", () => ({
  getSourceRow: vi.fn(),
  findSourceBySlug: vi.fn(),
  bankEntries: vi.fn(async () => []),
  listTopics: vi.fn(async () => ["teuta"]),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error(`REDIRECT ${url}`), { url });
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith("REDIRECT")) throw error;
  },
}));

const { generateStructuredContent } = await import("@/lib/ai/generate");
const studio = await import("@/lib/challenge/studio");
const actions = await import("@/lib/challenge/studio-actions");

const STORY = "0b6f6a3e-6a4f-4f6e-9a55-3b2c1d0e9f11";
const PAGE = {
  row: {
    id: STORY,
    slug: "queen-teuta",
    title: "Queen Teuta",
    excerpt: "The Illyrian queen who defied Rome.",
    category: "Ancient",
    body: ["She was the wife of King Agron, who died in 231 BC.", "Rome sent an army across the Adriatic for the first time."],
    status: "published",
  },
  slug: "queen-teuta",
  title: "Queen Teuta",
  published: true,
};

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

/** Runs an action that should redirect, and returns where to. */
async function redirected(run: Promise<unknown>): Promise<URL> {
  const error = await run.then(
    () => null,
    (failure: unknown) => failure,
  );
  expect(error).toBeInstanceOf(Error);
  return new URL((error as { url: string }).url, "http://studio");
}

beforeEach(() => {
  db.inserted = [];
  db.updated = [];
  db.insertError = null;
  db.updateError = null;
  db.updateData = [{ id: "x" }];
  db.selectData = [];
  vi.mocked(studio.getSourceRow).mockResolvedValue(PAGE);
  vi.mocked(studio.bankEntries).mockResolvedValue([
    { id: "1", question: "Which fortress did Skanderbeg hold against three sieges?", fact_key: "skanderbeg:kruja", status: "approved" },
  ]);
});

const question = (change: Record<string, unknown> = {}) => ({
  fact: "husband-agron",
  category: "person",
  difficulty: "easy",
  question: "Teuta came to power as the widow of which Illyrian king?",
  answers: ["Agron", "Gentius", "Bardylis", "Pleuratus"],
  explanation: "Teuta was the wife of King Agron. When he died in 231 BC she took over the kingdom.",
  evidence: ["She was the wife of King Agron"],
  ...change,
});

describe("generateQuestions", () => {
  const generate = (values: Record<string, string> = {}) =>
    actions.generateQuestions({}, form({ source: `story:${STORY}`, model: "claude-haiku-4-5", count: "3", ...values }));

  it("keeps the questions that pass, for review, and says why the others didn't", async () => {
    vi.mocked(generateStructuredContent).mockResolvedValue({
      data: {
        topic: "Teuta",
        period: "ancient",
        questions: [
          question(),
          question({ fact: "rome-army", question: "What did Rome do for the first time in Teuta's day?", evidence: ["Rome invaded Illyria"] }),
          question({ fact: "kruja", question: "Which fortress did Skanderbeg hold against three sieges?" }),
        ],
      },
      usage: { model: "claude-haiku-4-5", inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
    });

    const to = await redirected(generate());
    expect(to.pathname).toBe("/kalaja-cabb0da6/challenge/questions");
    expect(to.searchParams.get("status")).toBe("review");
    expect(to.searchParams.get("source")).toBe(`story:${STORY}`);
    expect(to.searchParams.get("notice")).toMatch(/^Added 1 question for review\. Skipped 2: /);
    expect(to.searchParams.get("notice")).toMatch(/evidence isn't on the page/);
    expect(to.searchParams.get("notice")).toMatch(/already in the bank/);

    expect(db.inserted).toHaveLength(1);
    const [row] = db.inserted[0];
    expect(row).toMatchObject({
      question: "Teuta came to power as the widow of which Illyrian king?",
      topic: "teuta",
      fact_key: "teuta:husband-agron",
      historical_period: "ancient",
      story_id: STORY,
      person_id: null,
      battle_id: null,
      status: "review",
      origin: "generated",
    });
    expect(row[`option_${row.correct_answer}`]).toBe("Agron");

    const request = vi.mocked(generateStructuredContent).mock.calls[0][0];
    expect(request.parts[0]).toMatchObject({ kind: "text" });
    expect((request.parts[0] as { text: string }).text).toContain("She was the wife of King Agron");
    expect(request.typeInstruction).toContain("Write 3 new multiple-choice questions");
  });

  it("refuses a page that isn't published, and doesn't call the AI", async () => {
    vi.mocked(studio.getSourceRow).mockResolvedValue({ ...PAGE, published: false });
    vi.mocked(generateStructuredContent).mockClear();
    expect(await generate()).toEqual({ error: expect.stringMatching(/Publish the page first/) });
    expect(generateStructuredContent).not.toHaveBeenCalled();
  });

  it("needs a page and a known model", async () => {
    expect(await generate({ source: "" })).toEqual({ error: expect.stringMatching(/Pick the page/) });
    expect(await generate({ model: "gpt-0" })).toEqual({ error: "Pick a model." });
  });

  it("reports an AI failure without storing anything", async () => {
    vi.mocked(generateStructuredContent).mockRejectedValue(new Error("ANTHROPIC_API_KEY is not set."));
    expect(await generate()).toEqual({ error: "ANTHROPIC_API_KEY is not set." });
    expect(db.inserted).toHaveLength(0);
  });
});

describe("importQuestions", () => {
  const file = (questions: unknown[]) =>
    JSON.stringify({ topic: "teuta", period: "ancient", source: "story:queen-teuta", questions });
  const fileQuestion = (change: Record<string, unknown> = {}) => {
    const { question: q, ...rest } = question(change);
    return { ...rest, q };
  };

  beforeEach(() => {
    vi.mocked(studio.findSourceBySlug).mockResolvedValue(PAGE.row);
  });

  it("adds checked questions, skipping those already in the bank", async () => {
    const to = await redirected(
      actions.importQuestions(
        {},
        form({ json: file([fileQuestion(), fileQuestion({ fact: "kruja", q: "Which fortress did Skanderbeg hold against three sieges?" })]), approve: "on" }),
      ),
    );
    expect(to.searchParams.get("status")).toBe("approved");
    expect(to.searchParams.get("notice")).toMatch(/^Added 1 question to the quiz\. Skipped 1/);
    expect(db.inserted[0]).toHaveLength(1);
    expect(db.inserted[0][0]).toMatchObject({ fact_key: "teuta:husband-agron", story_id: STORY, status: "approved", origin: "manual" });
  });

  it("adds nothing if any question has a problem", async () => {
    const state = await actions.importQuestions(
      {},
      form({ json: file([fileQuestion(), fileQuestion({ fact: "rome", q: "What did Rome do first?", evidence: "Rome burned Scodra" })]) }),
    );
    expect(state.problems).toEqual([expect.stringMatching(/^Question 2: .*Evidence not found/)]);
    expect(db.inserted).toHaveLength(0);
  });

  it("names a source page that doesn't exist", async () => {
    vi.mocked(studio.findSourceBySlug).mockResolvedValue(null);
    const state = await actions.importQuestions({}, form({ json: file([fileQuestion()]) }));
    expect(state.problems?.[0]).toMatch(/story:queen-teuta doesn't exist/);
  });
});

describe("saveQuestion", () => {
  const fields = {
    question: "Teuta came to power as the widow of which Illyrian king?",
    option_a: "Gentius",
    option_b: "Agron",
    option_c: "Bardylis",
    option_d: "Pleuratus",
    correct_answer: "b",
    explanation: "Teuta was the wife of King Agron. When he died in 231 BC she took over the kingdom.",
    difficulty: "easy",
    historical_period: "ancient",
    category: "person",
    topic: "teuta",
    fact_key: "",
    source: `story:${STORY}`,
    status: "approved",
    is_active: "on",
  };

  it("adds a question by hand, making a fact key if none is given", async () => {
    const to = await redirected(actions.saveQuestion({}, form(fields)));
    expect(to.pathname).toBe("/kalaja-cabb0da6/challenge/questions/00000000-0000-4000-8000-000000000999");
    expect(to.searchParams.get("notice")).toBe("Question added.");
    expect(db.inserted[0][0]).toMatchObject({
      option_b: "Agron",
      correct_answer: "b",
      fact_key: expect.stringMatching(/^teuta:/),
      story_id: STORY,
      status: "approved",
      is_active: true,
      origin: "manual",
    });
  });

  it("lists what is wrong", async () => {
    const state = await actions.saveQuestion({}, form({ ...fields, question: "Who?", option_c: "agron", status: "live" }));
    expect(state.problems).toEqual([
      "The question must be 10–300 characters.",
      "Two answers read the same.",
      "Pick a status.",
    ]);
  });

  it("refuses a duplicate", async () => {
    const state = await actions.saveQuestion({}, form({ ...fields, question: "Which fortress did Skanderbeg hold against three sieges?" }));
    expect(state.error).toMatch(/already in the bank/);
  });

  it("explains the database refusing a duplicate", async () => {
    db.insertError = { code: "23505", message: "duplicate key" };
    const state = await actions.saveQuestion({}, form(fields));
    expect(state.error).toMatch(/same wording or the same fact key/);
  });
});

describe("approving and moderating", () => {
  const id = "00000000-0000-4000-8000-000000000123";

  it("approves and goes back where it came from", async () => {
    const to = await redirected(
      actions.setQuestionState(form({ id, intent: "approve", back: "/kalaja-cabb0da6/challenge/questions?status=review" })),
    );
    expect(db.updated[0]).toMatchObject({ values: { status: "approved" }, filters: [["eq:id", id]] });
    expect(to.pathname).toBe("/kalaja-cabb0da6/challenge/questions");
    expect(to.searchParams.get("status")).toBe("review");
    expect(to.searchParams.get("notice")).toMatch(/Approved/);
  });

  it("never goes back to an address outside the Studio", async () => {
    const to = await redirected(actions.setQuestionState(form({ id, intent: "reject", back: "https://evil.example/" })));
    expect(to.pathname).toBe(`/kalaja-cabb0da6/challenge/questions/${id}`);
  });

  it("explains a fact clash on approval", async () => {
    db.updateError = { code: "23505", message: "duplicate key" };
    const to = await redirected(actions.setQuestionState(form({ id, intent: "approve" })));
    expect(to.searchParams.get("error")).toMatch(/already tests this fact/);
  });

  it("takes a result off the leaderboards, clearing its name", async () => {
    const to = await redirected(actions.removeBoardEntry(form({ id, back: "/kalaja-cabb0da6/leaderboard?q=rude" })));
    expect(db.updated[0].values).toMatchObject({ display_name: null, name_key: null, submitted_at: null });
    expect(db.updated[0].values.removed_at).toEqual(expect.any(String));
    expect(to.searchParams.get("q")).toBe("rude");
    expect(to.searchParams.get("notice")).toMatch(/Removed/);
  });

  it("says so when the result is already off", async () => {
    db.updateData = [];
    const to = await redirected(actions.removeBoardEntry(form({ id })));
    expect(to.searchParams.get("error")).toMatch(/no longer on the leaderboards/);
  });
});
