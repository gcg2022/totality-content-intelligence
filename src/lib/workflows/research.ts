import Parser from "rss-parser";
import { z } from "zod";
import { callStructured, untrusted } from "../ai/claude";
import { renderPrompt } from "../ai/prompts";
import { q, workspaceId } from "../db";

/**
 * Daily research scan: read the feeds of registered sources, store new items,
 * then let Haiku rate them and suggest an angle per brand. Feed text is
 * untrusted data. Only sources in the registry with a checked feed_url are read.
 */

export interface FeedEntry { title?: string; link?: string; isoDate?: string; contentSnippet?: string; content?: string }
export interface NewResearch { headline: string; url: string; publishedAt: string | null; excerpt: string | null }

const strip = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/** Feed entries to research rows: recent, with a title and an http(s) link, excerpt capped. */
export function normaliseEntries(entries: FeedEntry[], since: Date): NewResearch[] {
  const out: NewResearch[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    if (!e.title || !e.link || !/^https?:\/\//.test(e.link)) continue;
    const when = e.isoDate ? new Date(e.isoDate) : null;
    if (when && !Number.isNaN(when.getTime()) && when < since) continue;
    if (seen.has(e.link)) continue;
    seen.add(e.link);
    const text = e.contentSnippet ?? (e.content ? strip(e.content) : "");
    out.push({
      headline: strip(e.title).slice(0, 300),
      url: e.link,
      publishedAt: when && !Number.isNaN(when.getTime()) ? when.toISOString() : null,
      excerpt: text ? text.slice(0, 1200) : null,
    });
  }
  return out;
}

export async function fetchFeeds(opts: { days?: number; parser?: { parseURL(url: string): Promise<{ items: FeedEntry[] }> } } = {}) {
  const ws = await workspaceId();
  const parser = opts.parser ?? new Parser({ timeout: 15000, headers: { "User-Agent": "TotalityContentIntelligence/0.1 (research scan)" } });
  const since = new Date(Date.now() - (opts.days ?? 3) * 86400000);
  const sources = await q<{ id: string; key: string; feed_url: string }>(
    "select id, key, feed_url from sources where workspace_id = $1 and feed_url is not null and not banned", [ws],
  );
  const result = { sources: sources.length, inserted: 0, errors: [] as string[] };
  for (const s of sources) {
    try {
      const feed = await parser.parseURL(s.feed_url);
      for (const r of normaliseEntries(feed.items, since)) {
        const rows = await q(
          `insert into research_items (workspace_id, source_id, headline, evidence_excerpt, url, published_at)
           values ($1,$2,$3,$4,$5,$6) on conflict (workspace_id, url) where url is not null do nothing returning id`,
          [ws, s.id, r.headline, r.excerpt, r.url, r.publishedAt],
        );
        result.inserted += rows.length;
      }
    } catch (e) {
      result.errors.push(`${s.key}: ${String(e).slice(0, 200)}`);
    }
  }
  return result;
}

export const TriageSchema = z.object({
  items: z.array(z.object({
    id: z.string(),
    relevance: z.number().int().min(1).max(5),
    geography: z.enum(["dubai", "abu_dhabi", "uae", "gcc", "global"]),
    summary: z.string(),
    angles: z.object({ ber: z.string().nullable(), tre: z.string().nullable(), tca: z.string().nullable() }),
  })),
});

/** Rates untriaged items in batches. Items rated 1 are discarded. */
export async function triage(opts: { batchSize?: number; maxBatches?: number } = {}) {
  const ws = await workspaceId();
  const size = opts.batchSize ?? 20;
  let done = 0;
  for (let b = 0; b < (opts.maxBatches ?? 5); b++) {
    const items = await q<{ id: string; headline: string; evidence_excerpt: string | null; key: string; tier: string; published_at: string | null }>(
      `select r.id, r.headline, r.evidence_excerpt, s.key, s.tier, r.published_at from research_items r join sources s on s.id = r.source_id
       where r.workspace_id = $1 and r.relevance is null and r.status = 'new' order by r.created_at limit $2`,
      [ws, size],
    );
    if (!items.length) break;
    const out = await callStructured({
      workflow: "research_scan",
      system: renderPrompt("research"),
      user: `Rate each item. Return one entry per id.\n\n${untrusted("research", items.map((i) =>
        `id: ${i.id}\nsource: ${i.key} (tier ${i.tier})\npublished: ${i.published_at ?? "?"}\nheadline: ${i.headline}\n${i.evidence_excerpt ?? ""}`).join("\n\n"))}`,
      schema: TriageSchema,
      maxTokens: 8000,
      estimateUsd: 0.02,
    });
    const ids = new Set(items.map((i) => i.id));
    for (const r of out.items) {
      if (!ids.has(r.id)) continue; // never write to a row we did not send
      const angles = Object.fromEntries(Object.entries(r.angles).filter(([, v]) => !!v));
      await q(
        "update research_items set relevance = $2, geography = $3, summary = $4, brand_angles = $5, status = $6 where id = $1",
        [r.id, r.relevance, r.geography, r.summary, JSON.stringify(angles), r.relevance <= 1 ? "discarded" : "new"],
      );
      done++;
    }
    // anything the model skipped gets relevance 1 so the batch loop cannot spin on it
    const skipped = items.filter((i) => !out.items.some((r) => r.id === i.id)).map((i) => i.id);
    if (skipped.length) await q("update research_items set relevance = 1, status = 'discarded' where id = any($1::uuid[])", [skipped]);
  }
  return { triaged: done };
}

export async function researchScan() {
  const fetched = await fetchFeeds();
  const rated = await triage();
  return { ...fetched, ...rated };
}
