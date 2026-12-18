import { z } from "zod";
import { loadRegistry, citableSources } from "../config";
import { callStructured, untrusted } from "../ai/claude";
import { brandBySlug, renderPrompt } from "../ai/prompts";
import type { Workflow } from "../ai/models";
import { q } from "../db";
import { advance, getItem, saveVersion, type CitationInput, type ItemRow } from "../db/content";
import { approvedOpinions, askOpinion, verifiedFacts, writingSamples } from "../db/knowledge";
import { formatResearch, latestFeedback, recentHooks, researchFor, type ResearchRow } from "./context";

export const DraftSchema = z.object({
  hook: z.string().describe("First line, under 150 characters"),
  headline: z.string().nullable().describe("Article headline; null for posts"),
  body: z.string().describe("The full text, LinkedIn plain text, starting with the hook"),
  citations: z.array(z.object({
    source_key: z.string(),
    claim: z.string(),
    figure: z.string().nullable().describe("The number exactly as written in the body, e.g. '12%' or 'AED 1.2m'"),
    period_covered: z.string().nullable(),
    research_id: z.string().nullable(),
  })),
  questions_for_ber: z.array(z.object({ question: z.string(), topics: z.array(z.string()) })),
  visual_brief: z.object({
    kind: z.enum(["none", "data_card", "chart", "photo", "illustration"]),
    description: z.string(),
    data: z.array(z.object({ label: z.string(), value: z.string() })).describe("Exact numbers for any chart or card; drawn by code"),
  }),
});
export type Draft = z.infer<typeof DraftSchema>;

/** Ber's voice and all long-form go to the stronger model. */
export function writerWorkflow(item: Pick<ItemRow, "brand" | "format">): Workflow {
  return item.brand === "ber" || item.format === "article" || item.format === "newsletter" ? "writer_ber" : "writer";
}

/**
 * Keeps only citations the brand may use: the source must be in the registry,
 * allowed for the brand, and of a citable tier when it carries a number.
 * Returns the kept citations and a note for each one dropped.
 */
export function checkCitations(draft: Draft, brand: ItemRow["brand"], researchIds: Set<string>, registry = loadRegistry()) {
  const citable = new Set(citableSources(registry, brand).map((s) => s.key));
  const known = new Map(registry.sources.map((s) => [s.key, s]));
  const kept: CitationInput[] = [];
  const dropped: string[] = [];
  for (const c of draft.citations) {
    const src = known.get(c.source_key);
    if (!src) { dropped.push(`unknown source "${c.source_key}"`); continue; }
    if (!src.brands.includes(brand)) { dropped.push(`${c.source_key} is not a source for ${brand}`); continue; }
    if (c.figure && !citable.has(c.source_key)) { dropped.push(`${c.source_key} (tier ${src.tier}) cannot back the figure ${c.figure}`); continue; }
    kept.push({
      sourceKey: c.source_key,
      claim: c.claim,
      figure: c.figure ?? undefined,
      periodCovered: c.period_covered ?? undefined,
      researchItemId: c.research_id && researchIds.has(c.research_id) ? c.research_id : undefined,
    });
  }
  return { kept, dropped };
}

function writerTask(item: ItemRow, ctx: {
  research: ResearchRow[]; opinions: { question: string; answer: string | null }[]; facts: { statement: string; source: string | null }[];
  samples: string[]; hooks: string[]; feedback: string | null; previousBody: string | null; extra?: string;
}): string {
  const brief = {
    content_code: item.content_code, format: item.format, category: item.category, working_title: item.working_title,
    hook_idea: item.hook, target_audience: item.target_audience, audience_problem: item.audience_problem,
    key_message: item.key_message, business_objective: item.business_objective, funnel_stage: item.funnel_stage,
    cta: item.cta, destination_url: item.destination_url, visual_concept: item.visual_concept,
  };
  const parts = [
    "Write this piece.",
    `## Brief\n${JSON.stringify(brief, null, 2)}`,
    `## Research\n${ctx.research.length ? untrusted("research", formatResearch(ctx.research)) : "None available. Do not use any number."}`,
    `## Approved facts\n${ctx.facts.map((f) => `- ${f.statement} (${f.source ?? "internal"})`).join("\n") || "None."}`,
    `## Ber's approved opinions (his words)\n${ctx.opinions.map((o) => `- Q: ${o.question}\n  A: ${o.answer}`).join("\n") || "None yet. Ask him instead of guessing."}`,
  ];
  if (ctx.samples.length) parts.push(`## Writing samples (match rhythm, not topics)\n${untrusted("document", ctx.samples.join("\n---\n"))}`);
  parts.push(`## Recent hooks for this brand (do not repeat)\n${ctx.hooks.map((h) => `- ${h}`).join("\n") || "None."}`);
  if (ctx.extra) parts.push(ctx.extra);
  if (ctx.feedback) parts.push(`## Ber asked for this revision\n${ctx.feedback}\n\n## Previous version\n${ctx.previousBody ?? ""}`);
  return parts.join("\n\n");
}

export interface DraftResult { version: number; blocked: boolean; questions: number; droppedCitations: string[] }

/** Drafts (or redrafts) one item and moves it to fact_checking. */
export async function draftItem(itemId: string, opts: { extraContext?: string; assetIds?: string[] } = {}): Promise<DraftResult> {
  let item = await getItem(itemId);
  if (item.status === "idea") { await advance(itemId, "researching", "agent:writer"); item = await getItem(itemId); }
  if (item.status === "researching" || item.status === "revision_requested") { await advance(itemId, "drafting", "agent:writer"); item = await getItem(itemId); }
  if (item.status !== "drafting") throw new Error(`Cannot draft an item in status ${item.status}`);

  const brand = brandBySlug(item.brand);
  const [research, opinions, facts, samples, hooks, feedback] = await Promise.all([
    researchFor(item.brand),
    approvedOpinions(),
    verifiedFacts(item.brand),
    writingSamples(item.brand),
    recentHooks(item.brand),
    latestFeedback(itemId),
  ]);

  const draft = await callStructured({
    workflow: writerWorkflow(item),
    system: renderPrompt("writer", brand),
    user: writerTask(item, {
      research, opinions, facts, samples: samples.map((s) => s.body), hooks: hooks.filter((h) => h !== item.hook),
      feedback, previousBody: item.body, extra: opts.extraContext,
    }),
    schema: DraftSchema,
    contentItemId: itemId,
    estimateUsd: 0.6,
  });

  const { kept, dropped } = checkCitations(draft, item.brand, new Set(research.map((r) => r.id)));
  const saved = await saveVersion(itemId, {
    body: draft.body,
    headline: draft.headline,
    assetIds: opts.assetIds,
    citations: kept,
  }, "agent:writer");

  await q("update content_items set hook = $2, visual_concept = coalesce($3, visual_concept), updated_at = now() where id = $1",
    [itemId, draft.hook, draft.visual_brief.kind === "none" ? null : JSON.stringify(draft.visual_brief)]);
  for (const qn of draft.questions_for_ber) await askOpinion(qn.question, qn.topics, "agent:writer");
  const usedResearch = kept.map((c) => c.researchItemId).filter((x): x is string => !!x);
  if (usedResearch.length) await q("update research_items set status = 'used' where id = any($1::uuid[])", [usedResearch]);

  await advance(itemId, "fact_checking", "agent:writer");
  return {
    version: saved.version,
    blocked: saved.findings.some((f) => f.severity === "blocking"),
    questions: draft.questions_for_ber.length,
    droppedCitations: dropped,
  };
}
