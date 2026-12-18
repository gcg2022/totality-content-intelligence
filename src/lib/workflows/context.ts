import { q } from "../db";
import type { BrandSlug } from "../db/content";

/** Shared context loaders for the writer, editor and planner. */

export interface ResearchRow {
  id: string;
  source_key: string;
  source_name: string;
  tier: string;
  headline: string;
  summary: string | null;
  evidence_excerpt: string | null;
  url: string | null;
  published_at: string | null;
  angle: string | null;
}

export async function researchFor(brand: BrandSlug, opts: { days?: number; limit?: number; minRelevance?: number } = {}): Promise<ResearchRow[]> {
  return q<ResearchRow>(
    `select r.id, s.key as source_key, s.name as source_name, s.tier, r.headline, r.summary, r.evidence_excerpt, r.url,
            r.published_at, r.brand_angles ->> $1 as angle
     from research_items r join sources s on s.id = r.source_id join workspaces w on w.id = r.workspace_id
     where w.slug = coalesce(current_setting('tci.workspace', true), 'totality')
       and r.status in ('new', 'shortlisted') and r.brand_angles ? $1 and coalesce(r.relevance, 0) >= $2
       and coalesce(r.published_at, r.created_at) >= now() - make_interval(days => $3) and not s.banned
     order by r.status = 'shortlisted' desc, r.relevance desc nulls last, r.published_at desc nulls last limit $4`,
    [brand, opts.minRelevance ?? 3, opts.days ?? 30, opts.limit ?? 10],
  );
}

export async function recentHooks(brand: BrandSlug, days = 60): Promise<string[]> {
  const rows = await q<{ hook: string }>(
    `select coalesce(i.hook, i.working_title) as hook from content_items i join brands b on b.id = i.brand_id
     where b.slug = $1 and i.created_at >= now() - make_interval(days => $2) and i.status <> 'rejected'
     order by i.created_at desc limit 40`,
    [brand, days],
  );
  return rows.map((r) => r.hook);
}

export async function latestFeedback(itemId: string): Promise<string | null> {
  const rows = await q<{ feedback: string | null }>(
    "select feedback from approvals where content_item_id = $1 and decision = 'revision_requested' order by decided_at desc limit 1",
    [itemId],
  );
  return rows[0]?.feedback ?? null;
}

export function formatResearch(rows: ResearchRow[]): string {
  return rows
    .map((r) => [
      `id: ${r.id}`,
      `source: ${r.source_key} (${r.source_name}, tier ${r.tier})`,
      `published: ${r.published_at ?? "unknown"}`,
      `headline: ${r.headline}`,
      r.summary ? `summary: ${r.summary}` : null,
      r.evidence_excerpt ? `excerpt: ${r.evidence_excerpt}` : null,
      r.angle ? `angle for this brand: ${r.angle}` : null,
      r.url ? `url: ${r.url}` : null,
    ].filter(Boolean).join("\n"))
    .join("\n\n");
}
