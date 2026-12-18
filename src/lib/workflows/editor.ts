import { z } from "zod";
import { callStructured, untrusted } from "../ai/claude";
import { brandBySlug, renderPrompt } from "../ai/prompts";
import { one, q, tx } from "../db";
import { advance, getChecks, getCitations, getItem } from "../db/content";
import { approvedOpinions } from "../db/knowledge";
import type { Status } from "../content/lifecycle";
import { recentHooks } from "./context";
import { parseBrief, produceVisual } from "./creative";

export const EditorReportSchema = z.object({
  findings: z.array(z.object({
    check: z.enum(["facts", "sums", "labelling", "ber_voice", "regulatory", "humanize", "repetition", "reputation"]),
    severity: z.enum(["info", "warning", "blocking"]),
    detail: z.string().describe("What is wrong, quoting the words, and what would fix it"),
  })),
  summary: z.string().describe("One or two sentences for Ber"),
});
export type EditorReport = z.infer<typeof EditorReportSchema>;

/** Formats that need no visual before approval. */
const TEXT_FORMATS = new Set(["text", "link", "article", "newsletter"]);

/** Blocking checks only Ber can clear (he fills the gap himself), so the draft goes to him, still unapprovable. */
const NEEDS_BER = new Set(["open_placeholder"]);

/**
 * Where an item goes after review. Any other blocking finding sends it back
 * to the writer. Text-only formats skip creative; visual formats wait there
 * until their image is attached.
 */
export function routeAfterReview(format: string, hasAssets: boolean, checks: { check: string; severity: string }[], wantsDataCard = false): Status[] {
  if (checks.some((c) => c.severity === "blocking" && !NEEDS_BER.has(c.check))) return ["drafting"];
  if (wantsDataCard && !hasAssets && format !== "article" && format !== "newsletter") return ["creative_production"];
  if (TEXT_FORMATS.has(format) || hasAssets) return ["creative_production", "awaiting_approval"];
  return ["creative_production"];
}

export async function reviewItem(itemId: string): Promise<{ route: Status; report: EditorReport }> {
  const item = await getItem(itemId);
  if (item.status !== "fact_checking") throw new Error(`Cannot review an item in status ${item.status}`);
  const ver = await one<{ id: string; asset_ids: string[] }>(
    "select v.id, v.asset_ids from content_items i join content_versions v on v.id = i.current_version_id where i.id = $1",
    [itemId],
  );
  const [citations, lintChecks, hooks, opinions] = await Promise.all([
    getCitations(itemId), getChecks(itemId), recentHooks(item.brand), item.brand === "ber" ? approvedOpinions() : Promise.resolve([]),
  ]);
  const evidence = await q<{ claim: string; excerpt: string | null; summary: string | null; published_at: string | null }>(
    `select c.claim, r.evidence_excerpt as excerpt, r.summary, r.published_at from content_citations c
     join research_items r on r.id = c.research_item_id where c.content_version_id = $1`,
    [ver.id],
  );

  const user = [
    `Review this ${item.format} for ${item.brand_name} (${item.content_code}, category ${item.category}).`,
    `## Draft\n${item.headline ? `Headline: ${item.headline}\n\n` : ""}${item.body}`,
    `## Citations\n${citations.map((c) => `- ${c.claim} | figure ${c.figure ?? "-"} | ${c.source} (tier ${c.tier}) | period ${c.period_covered ?? "?"}`).join("\n") || "None."}`,
    `## Evidence behind the citations\n${evidence.length ? untrusted("research", evidence.map((e) => `${e.claim}\n${e.summary ?? ""}\n${e.excerpt ?? ""}\npublished ${e.published_at ?? "?"}`).join("\n\n")) : "None linked."}`,
    `## Deterministic checks already run\n${lintChecks.map((c) => `- [${c.severity}] ${c.check_name}: ${c.detail}`).join("\n") || "All passed."}`,
    `## Recent hooks\n${hooks.filter((h) => h !== item.hook).map((h) => `- ${h}`).join("\n") || "None."}`,
  ];
  if (item.brand === "ber") user.push(`## Ber's approved opinions\n${opinions.map((o) => `- ${o.question}: ${o.answer}`).join("\n") || "None."}`);

  const report = await callStructured({
    workflow: "editor",
    system: renderPrompt("editor", brandBySlug(item.brand)),
    user: user.join("\n\n"),
    schema: EditorReportSchema,
    contentItemId: itemId,
    estimateUsd: 0.4,
  });

  await tx(async (c) => {
    for (const f of report.findings) {
      await c.query(
        "insert into editorial_checks (content_version_id, check_name, severity, passed, detail) values ($1,$2,$3,false,$4)",
        [ver.id, `editor:${f.check}`, f.severity, f.detail],
      );
    }
    await c.query(
      "insert into editorial_checks (content_version_id, check_name, severity, passed, detail) values ($1,'editor:summary','info',true,$2)",
      [ver.id, report.summary],
    );
  });

  const checks = [...lintChecks.map((c) => ({ check: c.check_name, severity: c.severity })), ...report.findings];
  const brief = parseBrief(item.visual_concept);
  const wantsCard = !!brief && (brief.kind === "data_card" || brief.kind === "chart") && brief.data.length > 0;
  const steps = routeAfterReview(item.format, ver.asset_ids.length > 0, checks, wantsCard);
  for (const s of steps) await advance(itemId, s, "agent:editor");
  return { route: steps[steps.length - 1], report };
}

/** Draft, review, and redraft once if the editor blocks. */
export async function runItem(itemId: string, opts: { extraContext?: string; assetIds?: string[]; maxDrafts?: number } = {}) {
  const { draftItem } = await import("./writer");
  const max = opts.maxDrafts ?? 2;
  let last: { route: Status; report: EditorReport } | null = null;
  for (let i = 0; i < max; i++) {
    const editorNotes = last
      ? `## The editor blocked the previous draft. Fix these\n${last.report.findings.map((f) => `- [${f.severity}] ${f.check}: ${f.detail}`).join("\n")}\n\n## Previous draft\n${(await getItem(itemId)).body ?? ""}`
      : undefined;
    await draftItem(itemId, { assetIds: opts.assetIds, extraContext: [opts.extraContext, editorNotes].filter(Boolean).join("\n\n") || undefined });
    last = await reviewItem(itemId);
    if (last.route !== "drafting") break;
  }
  if (last?.route === "creative_production") {
    const made = await produceVisual(itemId);
    return { ...last, route: made.status as Status };
  }
  return last;
}
