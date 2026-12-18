import { describe, expect, it } from "vitest";
import { loadBrands } from "../src/lib/config";
import { renderPrompt } from "../src/lib/ai/prompts";
import { allocateCategories, planSlots } from "../src/lib/workflows/planner";
import { checkCitations, writerWorkflow, type Draft } from "../src/lib/workflows/writer";
import { routeAfterReview } from "../src/lib/workflows/editor";
import { normaliseEntries } from "../src/lib/workflows/research";
import { cronMatches, nextDubaiMonth } from "../src/worker/cron";
import { SCHEDULE } from "../src/worker/schedule";
import { HANDLERS } from "../src/worker/jobs";

const brand = (slug: string) => loadBrands().find((b) => b.slug === slug)!;

describe("planner slots", () => {
  it("spreads categories in proportion to the mix", () => {
    const cats = allocateCategories({ a: 50, b: 30, c: 20 }, 10);
    expect(cats.filter((c) => c === "a")).toHaveLength(5);
    expect(cats.filter((c) => c === "b")).toHaveLength(3);
    expect(cats.filter((c) => c === "c")).toHaveLength(2);
    expect(cats.slice(0, 2)).not.toEqual(["a", "a"]);
  });

  it("plans Ber's January 2027 from cadence, with Mondays kept for the deals readout", () => {
    const slots = planSlots(brand("ber"), "2027-01");
    const posts = slots.filter((s) => s.format !== "article");
    // Jan 2027: 4 Mondays, 4 Tuesdays, 4 Wednesdays, 4 Thursdays
    expect(posts).toHaveLength(16);
    expect(posts.filter((s) => s.reserved === "deals_readout")).toHaveLength(4);
    expect(slots.filter((s) => s.format === "article")).toHaveLength(2);
    // 08:30 Dubai is 04:30 UTC
    expect(posts[0].scheduledFor).toBe("2027-01-04T04:30:00.000Z");
    for (const s of slots) expect(s.category).not.toBe("");
  });

  it("gives company pages no deals slots and staggers their times", () => {
    const tre = planSlots(brand("tre"), "2027-02");
    expect(tre.some((s) => s.reserved)).toBe(false);
    expect(tre[0].scheduledFor.slice(11, 16)).toBe("08:00"); // 12:00 Dubai
    const tca = planSlots(brand("tca"), "2027-02");
    expect(tca.filter((s) => s.format === "article")).toHaveLength(1);
  });
});

const draft = (citations: Draft["citations"]): Draft => ({
  hook: "h", headline: null, body: "b", citations, questions_for_ber: [], visual_brief: { kind: "none", description: "", data: [] },
});

describe("writer citations", () => {
  it("keeps tier 1 and internal sources, drops news for numbers and unknown keys", () => {
    const { kept, dropped } = checkCitations(draft([
      { source_key: "dld_open_data", claim: "x", figure: "12%", period_covered: "2026", research_id: "r1" },
      { source_key: "gulf_news", claim: "y", figure: "AED 2m", period_covered: null, research_id: null },
      { source_key: "made_up", claim: "z", figure: null, period_covered: null, research_id: null },
      { source_key: "totality_deals", claim: "w", figure: "18%", period_covered: "week", research_id: "nope" },
    ]), "ber", new Set(["r1"]));
    expect(kept.map((k) => k.sourceKey)).toEqual(["dld_open_data", "totality_deals"]);
    expect(kept[0].researchItemId).toBe("r1");
    expect(kept[1].researchItemId).toBeUndefined();
    expect(dropped).toHaveLength(2);
  });

  it("refuses a source the brand may not use", () => {
    const { kept } = checkCitations(draft([{ source_key: "dfsa", claim: "x", figure: null, period_covered: null, research_id: null }]), "ber", new Set());
    expect(kept).toHaveLength(0);
  });

  it("sends Ber and long-form to the stronger writer", () => {
    expect(writerWorkflow({ brand: "ber", format: "text" })).toBe("writer_ber");
    expect(writerWorkflow({ brand: "tre", format: "article" })).toBe("writer_ber");
    expect(writerWorkflow({ brand: "tca", format: "text" })).toBe("writer");
  });
});

describe("editor routing", () => {
  it("sends blocked drafts back and holds visual posts without an image", () => {
    const c = (check: string, severity: string) => ({ check, severity });
    expect(routeAfterReview("text", false, [c("humanize", "warning"), c("facts", "blocking")])).toEqual(["drafting"]);
    expect(routeAfterReview("text", false, [c("humanize", "warning")])).toEqual(["creative_production", "awaiting_approval"]);
    expect(routeAfterReview("image", false, [])).toEqual(["creative_production"]);
    expect(routeAfterReview("image", true, [c("x", "info")])).toEqual(["creative_production", "awaiting_approval"]);
  });

  it("sends a text post with a data card through the creative step", () => {
    expect(routeAfterReview("text", false, [], true)).toEqual(["creative_production"]);
    expect(routeAfterReview("article", false, [], true)).toEqual(["creative_production", "awaiting_approval"]);
  });

  it("sends a draft waiting on Ber's own words to Ber, not back to the writer", () => {
    expect(routeAfterReview("text", false, [{ check: "open_placeholder", severity: "blocking" }])).toEqual(["creative_production", "awaiting_approval"]);
  });
});

describe("research feed parsing", () => {
  it("keeps recent linked items once and strips markup", () => {
    const since = new Date("2026-12-15T00:00:00Z");
    const out = normaliseEntries([
      { title: "<b>DLD</b> data", link: "https://a.example/1", isoDate: "2026-12-17T10:00:00Z", content: "<p>Sales up</p>" },
      { title: "dup", link: "https://a.example/1", isoDate: "2026-12-17T10:00:00Z" },
      { title: "old", link: "https://a.example/2", isoDate: "2026-11-01T10:00:00Z" },
      { title: "no link" },
      { title: "bad scheme", link: "javascript:alert(1)" },
    ], since);
    expect(out).toHaveLength(1);
    expect(out[0].headline).toBe("DLD data");
    expect(out[0].excerpt).toBe("Sales up");
  });
});

describe("prompts", () => {
  it("renders every prompt with no unfilled variables", () => {
    for (const name of ["writer", "editor", "planner"] as const) {
      const text = renderPrompt(name, brand("tre"));
      expect(text).not.toMatch(/\{\{\w+\}\}/);
      expect(text).toContain("Totality Real Estate");
    }
    expect(renderPrompt("research")).toContain("tca");
  });
});

describe("worker schedule", () => {
  it("matches cron in Dubai time", () => {
    // 05:30 Dubai = 01:30 UTC
    expect(cronMatches("30 5 * * *", new Date("2026-12-18T01:30:00Z"))).toBe(true);
    expect(cronMatches("30 5 * * *", new Date("2026-12-18T05:30:00Z"))).toBe(false);
    // Monday 07:00 Dubai; 2026-12-21 is a Monday
    expect(cronMatches("0 7 * * 1", new Date("2026-12-21T03:00:00Z"))).toBe(true);
    expect(cronMatches("*/5 * * * *", new Date("2026-12-21T03:05:00Z"))).toBe(true);
    expect(cronMatches("*/5 * * * *", new Date("2026-12-21T03:06:00Z"))).toBe(false);
  });

  it("knows next month across the year end and has a handler for every job", () => {
    expect(nextDubaiMonth(new Date("2026-12-25T06:00:00Z"))).toBe("2027-01");
    expect(nextDubaiMonth(new Date("2026-12-31T21:00:00Z"))).toBe("2027-02"); // already 1 Jan in Dubai
    for (const j of SCHEDULE) expect(HANDLERS[j.name]).toBeTypeOf("function");
  });
});
