/**
 * Integration test against a real Postgres (with pgvector). Skipped unless
 * TEST_DATABASE_URL points at a server where we may create throwaway databases.
 */
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const admin = process.env.TEST_DATABASE_URL;
const dbName = `tci_test_${process.pid}`;

describe.skipIf(!admin)("content repository (postgres)", () => {
  let content: typeof import("../src/lib/db/content");

  beforeAll(async () => {
    const c = new Client({ connectionString: admin });
    await c.connect();
    await c.query(`create database ${dbName}`);
    await c.end();
    const url = new URL(admin!);
    url.pathname = `/${dbName}`;
    process.env.DATABASE_URL = url.toString();
    const db = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    await db.query(readFileSync("supabase/migrations/0001_init.sql", "utf8"));
    for (const m of ["0002_step3.sql", "0003_step4.sql"]) {
      try { await db.query(readFileSync(`supabase/migrations/${m}`, "utf8")); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
    }
    await db.query(readFileSync("supabase/seed.sql", "utf8"));
    await db.end();
    content = await import("../src/lib/db/content");
  });

  afterAll(async () => {
    const { pool } = await import("../src/lib/db/index");
    await pool().end();
    const c = new Client({ connectionString: admin });
    await c.connect();
    await c.query(`drop database if exists ${dbName}`);
    await c.end();
  });

  it("walks an item from idea to scheduled, and re-approval after an edit", async () => {
    const item = await content.createItem({ brand: "tre", format: "text", category: "market_intelligence", workingTitle: "Test", scheduledFor: "2027-01-05T05:00:00Z" });
    expect(item.content_code).toBe("TRE-2027-01-001");
    for (const s of ["researching", "drafting"] as const) await content.advance(item.id, s, "test");

    const bad = await content.saveVersion(item.id, { body: "Prices rose 12% \u2014 again." }, "agent:writer");
    expect(bad.findings.some((f) => f.check === "em_dash")).toBe(true);

    const good = await content.saveVersion(item.id, {
      body: "Prices rose 12% in Business Bay over the year.",
      citations: [{ sourceKey: "dld_open_data", claim: "Business Bay prices rose 12% year on year", figure: "12%", periodCovered: "2026" }],
    }, "agent:writer");
    expect(good.findings.filter((f) => f.severity === "blocking")).toHaveLength(0);
    expect((await content.getCitations(item.id))[0].source).toBe("Dubai Land Department open data");

    for (const s of ["fact_checking", "creative_production", "awaiting_approval"] as const) await content.advance(item.id, s, "test");
    await content.approve(item.id, "user:ber");
    await content.schedule(item.id, "user:ber");
    expect((await content.getItem(item.id)).status).toBe("scheduled");

    await content.saveVersion(item.id, { body: "Prices rose 12% in Business Bay over the year. Edited.", citations: [{ sourceKey: "dld_open_data", claim: "x", figure: "12%" }] }, "user:ber");
    const after = await content.getItem(item.id);
    expect(after.status).toBe("awaiting_approval");
    await expect(content.schedule(item.id, "user:ber")).rejects.toThrow();
  });

  it("refuses to approve a version with blocking checks", async () => {
    const item = await content.createItem({ brand: "tca", format: "text", category: "macro", workingTitle: "Blocked" });
    for (const s of ["researching", "drafting"] as const) await content.advance(item.id, s, "test");
    await content.saveVersion(item.id, { body: "We are accepting investment mandates." }, "agent:writer");
    for (const s of ["fact_checking", "creative_production", "awaiting_approval"] as const) await content.advance(item.id, s, "test");
    await expect(content.approve(item.id, "user:ber")).rejects.toThrow(/blocking/);
  });

  it("refuses to approve an image post with no image", async () => {
    const item = await content.createItem({ brand: "tre", format: "image", category: "market_intelligence", workingTitle: "No picture" });
    for (const s of ["researching", "drafting"] as const) await content.advance(item.id, s, "test");
    await content.saveVersion(item.id, { body: "Handover season is here." }, "agent:writer");
    for (const s of ["fact_checking", "creative_production", "awaiting_approval"] as const) await content.advance(item.id, s, "test");
    await expect(content.approve(item.id, "user:ber")).rejects.toThrow(/visual/);
  });

  it("refuses an AI call once the workflow's monthly budget is spent, and logs it", async () => {
    const { callStructured, BudgetExceeded } = await import("../src/lib/ai/claude");
    const { q } = await import("../src/lib/db/index");
    await q("insert into budgets (workspace_id, workflow, monthly_limit_usd) select id, 'writer', 0 from workspaces where slug = 'totality'");
    const { z } = await import("zod");
    await expect(callStructured({ workflow: "writer", system: "s", user: "u", schema: z.object({ a: z.string() }) })).rejects.toBeInstanceOf(BudgetExceeded);
    const runs = await q<{ status: string }>("select status from agent_runs where workflow = 'writer'");
    expect(runs.map((r) => r.status)).toEqual(["skipped_budget"]);
  });
});
