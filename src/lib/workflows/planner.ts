import { z } from "zod";
import type { Brand } from "../config";
import { loadBrands } from "../config";
import { callStructured, untrusted } from "../ai/claude";
import { renderPrompt } from "../ai/prompts";
import { q } from "../db";
import { createItem, type NewItem } from "../db/content";
import { askOpinion } from "../db/knowledge";
import { formatResearch, recentHooks, researchFor } from "./context";

/**
 * Monthly planning. Code decides how many slots there are and when (from each
 * brand's cadence); the model only decides what goes in them. Planned items
 * start as "idea": approving the calendar approves nothing for publication.
 */

const DUBAI_OFFSET_H = 4; // Asia/Dubai, no daylight saving

/** Post days (0 = Sunday) by posts per week. Tuesday to Thursday first. */
const POST_DAYS: Record<number, number[]> = {
  1: [3], 2: [2, 4], 3: [2, 3, 4], 4: [1, 2, 3, 4], 5: [1, 2, 3, 4, 5],
  6: [1, 2, 3, 4, 5, 6], 7: [0, 1, 2, 3, 4, 5, 6],
};
/** Local posting time per brand, staggered so the three accounts do not post at once. */
const POST_TIME: Record<Brand["slug"], [number, number]> = { ber: [8, 30], tca: [9, 30], tre: [12, 0] };
const ARTICLE_TIME: [number, number] = [10, 0];

export interface Slot {
  brand: Brand["slug"];
  scheduledFor: string;               // ISO, UTC
  localDate: string;                  // YYYY-MM-DD in Dubai
  format: NewItem["format"];
  category: string;
  reserved?: "deals_readout";         // filled by the deals stream, not the planner
}

function dubaiIso(y: number, m: number, d: number, [hh, mm]: [number, number]): string {
  return new Date(Date.UTC(y, m - 1, d, hh - DUBAI_OFFSET_H, mm)).toISOString();
}

/** Smooth weighted round robin: categories in proportion to the mix, spread out. */
export function allocateCategories(mix: Record<string, number>, n: number): string[] {
  const keys = Object.keys(mix).sort();
  const total = keys.reduce((a, k) => a + mix[k], 0);
  const current = Object.fromEntries(keys.map((k) => [k, 0])) as Record<string, number>;
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    for (const k of keys) current[k] += mix[k];
    const pick = keys.reduce((best, k) => (current[k] > current[best] ? k : best), keys[0]);
    current[pick] -= total;
    out.push(pick);
  }
  return out;
}

export function planSlots(brand: Brand, month: string): Slot[] {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) throw new Error(`Bad month ${month}; use YYYY-MM`);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const postDays = POST_DAYS[brand.cadence_start.posts_per_week];
  const hasDeals = !!brand.special_streams && "distressed_deals" in brand.special_streams;
  const pad = (x: number) => String(x).padStart(2, "0");

  const posts: Slot[] = [];
  const wednesdays: number[] = [];
  for (let d = 1; d <= days; d++) {
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (dow === 3) wednesdays.push(d);
    if (!postDays.includes(dow)) continue;
    const localDate = `${y}-${pad(m)}-${pad(d)}`;
    const reserved = hasDeals && dow === 1 ? "deals_readout" as const : undefined;
    posts.push({
      brand: brand.slug, scheduledFor: dubaiIso(y, m, d, POST_TIME[brand.slug]), localDate,
      format: reserved ? "image" : "text", category: reserved ?? "", reserved,
    });
  }
  const open = posts.filter((s) => !s.reserved);
  allocateCategories(brand.content_mix, open.length).forEach((c, i) => { open[i].category = c; });

  const articles: Slot[] = [];
  const k = brand.cadence_start.articles_per_month;
  for (let i = 0; i < k && wednesdays.length; i++) {
    const d = wednesdays[Math.min(wednesdays.length - 1, Math.floor(((i + 0.5) * wednesdays.length) / k))];
    articles.push({
      brand: brand.slug, scheduledFor: dubaiIso(y, m, d, ARTICLE_TIME), localDate: `${y}-${pad(m)}-${pad(d)}`,
      format: "article", category: "",
    });
  }
  allocateCategories(brand.content_mix, articles.length).forEach((c, i) => { articles[i].category = c; });

  return [...posts, ...articles].sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
}

export const PlanSchema = z.object({
  slots: z.array(z.object({
    slot: z.number().int(),
    working_title: z.string(),
    hook: z.string(),
    target_audience: z.string(),
    audience_problem: z.string(),
    key_message: z.string(),
    business_objective: z.string(),
    funnel_stage: z.enum(["awareness", "consideration", "conversion", "relationship"]),
    cta: z.string(),
    visual_concept: z.string(),
    research_ids: z.array(z.string()),
    needs_ber: z.string().nullable(),
  })),
});

/** Plans one month for every brand that has nothing planned yet. Returns items created per brand. */
export async function planMonth(month: string, opts: { brands?: Brand["slug"][]; events?: string } = {}) {
  const brands = loadBrands().filter((b) => !opts.brands || opts.brands.includes(b.slug));
  const created: Record<string, number> = {};
  for (const brand of brands) {
    const slots = planSlots(brand, month);
    const from = slots[0]?.scheduledFor;
    if (!from) continue;
    const existing = await q<{ n: number }>(
      `select count(*)::int as n from content_items i join brands b on b.id = i.brand_id
       where b.slug = $1 and to_char(i.scheduled_for at time zone 'Asia/Dubai', 'YYYY-MM') = $2`,
      [brand.slug, month],
    );
    if (existing[0].n > 0) { created[brand.slug] = 0; continue; }

    const fillable = slots.map((s, i) => ({ ...s, i })).filter((s) => !s.reserved);
    const research = await researchFor(brand.slug, { limit: 25 });
    const hooks = await recentHooks(brand.slug);
    const plan = await callStructured({
      workflow: "planner",
      system: renderPrompt("planner", brand),
      user: [
        `Plan ${month} for ${brand.name}. Fill every slot below, one entry per slot number.`,
        `## Slots\n${fillable.map((s) => `slot ${s.i}: ${s.localDate}, ${s.format}, category ${s.category}`).join("\n")}`,
        `## Research (last 30 days)\n${research.length ? untrusted("research", formatResearch(research)) : "None yet."}`,
        `## Known events\n${opts.events ?? "None given."}`,
        `## Recent hooks and titles\n${hooks.map((h) => `- ${h}`).join("\n") || "None."}`,
      ].join("\n\n"),
      schema: PlanSchema,
      estimateUsd: 1.5,
    });

    const bySlot = new Map(plan.slots.map((p) => [p.slot, p]));
    let n = 0;
    for (const [i, s] of slots.entries()) {
      const p = bySlot.get(i);
      if (s.reserved === "deals_readout") {
        await createItem({ brand: s.brand, format: "image", category: "deals_readout", workingTitle: `Distressed deals readout, week of ${s.localDate}`, scheduledFor: s.scheduledFor, campaignCode: "distressed-deals", funnelStage: "conversion" });
        n++;
        continue;
      }
      if (!p) continue; // the model skipped a slot: leave it empty rather than invent one
      await createItem({
        brand: s.brand, format: s.format, category: s.category, workingTitle: p.working_title, hook: p.hook,
        targetAudience: p.target_audience, audienceProblem: p.audience_problem, keyMessage: p.key_message,
        businessObjective: p.business_objective, funnelStage: p.funnel_stage, cta: p.cta, visualConcept: p.visual_concept,
        scheduledFor: s.scheduledFor, campaignCode: `plan-${month}`,
      });
      if (p.needs_ber) await askOpinion(p.needs_ber, [s.category], "agent:planner");
      if (p.research_ids.length) {
        await q("update research_items set status = 'shortlisted' where id::text = any($1::text[]) and status = 'new'", [p.research_ids]);
      }
      n++;
    }
    created[brand.slug] = n;
  }
  return created;
}
