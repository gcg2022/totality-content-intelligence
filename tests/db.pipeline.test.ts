/**
 * End-to-end pipeline on a real Postgres, with the Claude client replaced by a
 * fake that returns fixed structured output. Skipped unless TEST_DATABASE_URL is set.
 * FIXTURE DATA: every deal and draft here is invented for the test.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const admin = process.env.TEST_DATABASE_URL;
const dbName = `tci_pipe_${process.pid}`;
const storage = mkdtempSync(join(tmpdir(), "tci-storage-"));

vi.mock("../src/lib/ai/claude", () => ({
  BudgetExceeded: class extends Error {},
  untrusted: (tag: string, body: string) => `<${tag}>${body}</${tag}>`,
  callStructured: vi.fn(async (args: { workflow: string; user: string }) => {
    if (args.workflow === "planner") {
      const slots = [...args.user.matchAll(/^slot (\d+):/gm)].map((m) => Number(m[1]));
      return {
        slots: slots.map((slot) => ({
          slot, working_title: `Planned piece ${slot}`, hook: `Hook ${slot}`, target_audience: "family offices",
          audience_problem: "p", key_message: "k", business_objective: "relationships", funnel_stage: "awareness",
          cta: "Reply with a question", visual_concept: "none", research_ids: [], needs_ber: slot === slots[0] ? "Which cross-border structure do clients ask about most?" : null,
        })),
      };
    }
    if (args.workflow === "reporter") {
      // the first attempt invents a number; the check must reject it
      const bad = !(globalThis as { __reported?: boolean }).__reported;
      (globalThis as { __reported?: boolean }).__reported = true;
      return { actions: ["Answer the open questions"], what_happened: bad ? "Impressions rose 37%." : "One post was published, in simulated mode.", what_worked: "Not enough data yet.", next_week_or_month: "Import the LinkedIn exports." };
    }
    if (args.user.includes('"category": "data_card_test"')) {
      return {
        hook: "Two areas, two very different years.", headline: null,
        body: "Two areas, two very different years. Business Bay prices rose 12% and JVC rose 8%.",
        citations: [
          { source_key: "dld_open_data", claim: "Business Bay prices", figure: "12%", period_covered: "2026", research_id: null },
          { source_key: "dld_open_data", claim: "JVC prices", figure: "8%", period_covered: "2026", research_id: null },
        ],
        questions_for_ber: [], visual_brief: { kind: "data_card", description: "price change by area", data: [{ label: "Business Bay", value: "12%" }, { label: "JVC", value: "8%" }] },
      };
    }
    if (args.workflow === "editor") return { findings: [{ check: "humanize", severity: "info", detail: "Reads fine." }], summary: "Ready for Ber." };
    if (args.user.includes("totality_deals")) {
      return {
        hook: "Four verified distressed deals this week.", headline: null,
        body: "Four verified distressed deals this week. The median sits 20% under the original price, and Dubai Marina has two of them.",
        citations: [{ source_key: "totality_deals", claim: "median discount", figure: "20%", period_covered: "week", research_id: null }],
        questions_for_ber: [], visual_brief: { kind: "data_card", description: "readout card", data: [] },
      };
    }
    return {
      hook: "Two jurisdictions, one holding company, and a liquidity question nobody planned for.", headline: null,
      body: "Two jurisdictions, one holding company, and a liquidity question nobody planned for. [Ber: which structure do clients ask about most?]",
      citations: [], questions_for_ber: [{ question: "Which structure do clients ask about most?", topics: ["structures"] }],
      visual_brief: { kind: "none", description: "", data: [] },
    };
  }),
}));

describe.skipIf(!admin)("content pipeline (postgres, fake Claude)", () => {
  beforeAll(async () => {
    const c = new Client({ connectionString: admin });
    await c.connect();
    await c.query(`create database ${dbName}`);
    await c.end();
    const url = new URL(admin!);
    url.pathname = `/${dbName}`;
    process.env.DATABASE_URL = url.toString();
    process.env.STORAGE_DIR = storage;
    const db = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    for (const f of ["0001_init.sql", "0002_step3.sql", "0003_step4.sql"]) await db.query(readFileSync(`supabase/migrations/${f}`, "utf8"));
    await db.query(readFileSync("supabase/seed.sql", "utf8"));
    await db.end();
  });

  afterAll(async () => {
    const { pool } = await import("../src/lib/db/index");
    await pool().end();
    const c = new Client({ connectionString: admin });
    await c.connect();
    await c.query(`drop database if exists ${dbName}`);
    await c.end();
    rmSync(storage, { recursive: true, force: true });
  });

  it("plans a month once, drafts, reviews, and publishes in simulated mode only after approval", async () => {
    const { planMonth } = await import("../src/lib/workflows/planner");
    const content = await import("../src/lib/db/content");
    const { runItem } = await import("../src/lib/workflows/editor");
    const { publishDue } = await import("../src/lib/workflows/publish");
    const { q } = await import("../src/lib/db/index");

    const created = await planMonth("2027-01", { brands: ["tca"] });
    expect(created.tca).toBe(9); // 2 posts a week over Jan 2027 (4 Tue + 4 Thu) plus 1 article
    expect((await planMonth("2027-01", { brands: ["tca"] })).tca).toBe(0);

    const [item] = (await content.listItems({ brand: "tca", status: ["idea"] })).filter((i) => i.format === "text");
    const routed = await runItem(item.id);
    expect(routed?.route).toBe("awaiting_approval");
    // the open placeholder for Ber is a blocking lint check, so it cannot be approved yet
    await expect(content.approve(item.id, "user:ber")).rejects.toThrow(/blocking/);
    const opinions = await q<{ question: string }>("select question from opinions where status = 'asked'");
    expect(opinions.length).toBeGreaterThanOrEqual(2);

    // Ber fills the gap himself: a new version, now clean
    await content.saveVersion(item.id, { body: "Two jurisdictions, one holding company, and a liquidity question nobody planned for. Most clients ask about this one first." }, "user:ber");
    await content.approve(item.id, "user:ber");
    await content.schedule(item.id, "user:ber");

    const early = await publishDue(undefined, new Date("2026-12-31T00:00:00Z"));
    expect(early.published).toBe(0);

    await content.setPublishingPaused(true, "user:ber");
    expect((await publishDue(undefined, new Date("2027-02-01T00:00:00Z"))).paused).toBe(true);
    await content.setPublishingPaused(false, "user:ber");

    const res = await publishDue(undefined, new Date("2027-02-01T00:00:00Z"));
    expect(res.published).toBe(1);
    const pubs = await q<{ method: string; external_post_id: string }>("select method, external_post_id from publications");
    expect(pubs).toHaveLength(1);
    expect(pubs[0].method).toBe("simulated");
    expect((await content.getItem(item.id)).status).toBe("published");
    expect((await publishDue(undefined, new Date("2027-02-01T00:00:00Z"))).published).toBe(0);
  });

  it("syncs deals, draws the readout card, and puts Ber's readout up for approval", async () => {
    const { syncDeals, weeklyReadout } = await import("../src/lib/workflows/deals");
    const content = await import("../src/lib/db/content");
    const { q } = await import("../src/lib/db/index");
    const fixture = (id: string, area: string, asking: number, verified = true) => ({
      externalId: id, area, propertyType: "apartment", askingAed: asking, originalAed: 1000000, dldVerified: verified, status: "live" as const,
    });
    const source = (deals: ReturnType<typeof fixture>[]) => ({ name: "fixture", fetch: async () => deals });

    expect(await syncDeals(source([fixture("A", "Dubai Marina", 800000), fixture("B", "Dubai Marina", 850000), fixture("C", "JVC", 750000), fixture("D", "JLT", 820000), fixture("E", "JLT", 900000)])))
      .toEqual({ received: 5, withdrawn: 0 });
    expect(await syncDeals(source([fixture("A", "Dubai Marina", 800000), fixture("B", "Dubai Marina", 850000), fixture("C", "JVC", 750000), fixture("D", "JLT", 820000)])))
      .toEqual({ received: 4, withdrawn: 1 });

    const out = await weeklyReadout(new Date("2026-12-21T03:00:00Z"));
    expect(out).toMatchObject({ route: "awaiting_approval" });
    const item = await content.getItem((out as { itemId: string }).itemId);
    expect(item.brand).toBe("ber");
    expect(item.scheduled_for && new Date(item.scheduled_for).toISOString()).toBe("2026-12-21T04:30:00.000Z");
    expect(existsSync((out as { asset: string }).asset)).toBe(true);
    const [ver] = await q<{ asset_ids: string[] }>("select asset_ids from content_versions where id = (select current_version_id from content_items where id = $1)", [item.id]);
    expect(ver.asset_ids).toHaveLength(1);
    expect((await content.getCitations(item.id))[0].source).toBe("Totality distressed deals");
    await content.approve(item.id, "user:ber");
  });

  it("runs a scheduled job at most once per slot", async () => {
    const { runJob } = await import("../src/worker/jobs");
    const slot = new Date("2027-01-01T06:00:00Z");
    expect((await runJob("metrics-collect", slot))?.status).toBe("skipped");
    expect(await runJob("metrics-collect", slot)).toBeNull();
  });

  it("draws a data card for a text post from its cited figures and sends it for approval", async () => {
    const content = await import("../src/lib/db/content");
    const { runItem } = await import("../src/lib/workflows/editor");
    const item = await content.createItem({ brand: "tre", format: "text", category: "data_card_test", workingTitle: "Area price change", scheduledFor: "2027-01-12T08:00:00Z" });
    const out = await runItem(item.id);
    expect(out?.route).toBe("awaiting_approval");
    const after = await content.getItem(item.id);
    expect(after.format).toBe("image");
    const assets = await content.getAssets(item.id);
    expect(assets).toHaveLength(1);
    expect(assets[0].kind).toBe("chart");
    expect(existsSync(assets[0].storage_path)).toBe(true);
    await content.approve(item.id, "user:ber");
  });

  it("imports a LinkedIn export twice without double counting, and credits a lead by content code", async () => {
    const { importExport, brandStats } = await import("../src/lib/workflows/analytics");
    const { addLead } = await import("../src/lib/workflows/leads");
    const content = await import("../src/lib/db/content");
    const csv = "Post URL,Post publish date,Impressions,Reactions,Comments,Reposts\nhttps://www.linkedin.com/feed/update/urn:li:activity:1,12/15/2026,1000,30,5,5\nhttps://www.linkedin.com/feed/update/urn:li:activity:2,12/16/2026,3000,,,\n";
    expect((await importExport("ber", "posts.csv", Buffer.from(csv), "user:ber")).posts).toBe(2);
    await importExport("ber", "posts.csv", Buffer.from(csv.replace("3000,,,", "3200,,,")), "user:ber");
    const ber = (await brandStats("2026-12-14", "2026-12-21")).find((s) => s.brand === "ber")!;
    expect(ber.posts).toBe(2);
    expect(ber.medianImpressions).toBe(2100);
    expect(ber.engagementRatePct).toBe(4); // (30+5+5)/1000; the post without reactions is left out

    const [item] = await content.listItems({ brand: "ber" });
    const lead = await addLead({ brand: "ber", channel: "whatsapp", utmContent: item.content_code.toLowerCase() }, "user:ber");
    expect(lead.attributedTo).toBe(item.content_code);
    expect((await addLead({ channel: "form", utmContent: "BER-1999-01-001" }, "user:ber")).attributedTo).toBeNull();
  });

  it("builds a report whose summary only uses numbers from the data", async () => {
    const { buildReport, listReports } = await import("../src/lib/workflows/reports");
    const r = await buildReport("weekly", new Date("2026-12-21T04:30:00Z"));
    expect(r).toMatchObject({ start: "2026-12-14", end: "2026-12-21", narrative: true });
    const [saved] = await listReports();
    expect(saved.narrative).not.toContain("37");
    expect(saved.data.linkedin.by_brand.find((b) => b.brand === "ber")?.posts).toBe(2);
    // the two leads above were logged now; count them only if now falls in that week
    const inWeek = Date.now() >= Date.parse("2026-12-14T00:00:00+04:00") && Date.now() < Date.parse("2026-12-21T00:00:00+04:00");
    expect(saved.data.leads.reduce((a, l) => a + l.leads, 0)).toBe(inWeek ? 2 : 0);
  });
});
