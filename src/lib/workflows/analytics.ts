import { audit, one, q, tx, workspaceId } from "../db";
import type { BrandSlug } from "../db/content";
import { parseExport } from "../integrations/linkedin/exports";

/**
 * Imports a LinkedIn analytics export for one brand. Re-importing the same or a
 * newer export updates numbers in place; a value missing from the new file
 * never wipes one we already have.
 */
export async function importExport(brand: BrandSlug, fileName: string, bytes: Buffer, actor: string) {
  const parsed = await parseExport(fileName, bytes);
  const ws = await workspaceId();
  const b = await one<{ id: string }>("select id from brands where workspace_id = $1 and slug = $2", [ws, brand]);
  await tx(async (c) => {
    for (const p of parsed.posts) {
      await c.query(
        `insert into post_stats (workspace_id, brand_id, post_url, posted_at, post_text, impressions, members_reached, reactions,
           comments, reposts, clicks, follows, import_file, raw, content_item_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
           (select p.content_item_id from publications p where p.external_url = $3 limit 1))
         on conflict (workspace_id, brand_id, post_url) do update set
           posted_at = coalesce(excluded.posted_at, post_stats.posted_at), post_text = coalesce(excluded.post_text, post_stats.post_text),
           impressions = coalesce(excluded.impressions, post_stats.impressions), members_reached = coalesce(excluded.members_reached, post_stats.members_reached),
           reactions = coalesce(excluded.reactions, post_stats.reactions), comments = coalesce(excluded.comments, post_stats.comments),
           reposts = coalesce(excluded.reposts, post_stats.reposts), clicks = coalesce(excluded.clicks, post_stats.clicks),
           follows = coalesce(excluded.follows, post_stats.follows), import_file = excluded.import_file, imported_at = now(),
           content_item_id = coalesce(excluded.content_item_id, post_stats.content_item_id)`,
        [ws, b.id, p.postUrl, p.postedAt, p.text, p.impressions, p.membersReached, p.reactions, p.comments, p.reposts, p.clicks, p.follows, fileName, JSON.stringify(p)],
      );
    }
    for (const d of parsed.daily) {
      await c.query(
        `insert into account_daily_stats (workspace_id, brand_id, day, impressions, members_reached, new_followers, total_followers, import_file)
         values ($1,$2,$3,$4,$5,$6,$7,$8)
         on conflict (workspace_id, brand_id, day) do update set
           impressions = coalesce(excluded.impressions, account_daily_stats.impressions),
           members_reached = coalesce(excluded.members_reached, account_daily_stats.members_reached),
           new_followers = coalesce(excluded.new_followers, account_daily_stats.new_followers),
           total_followers = coalesce(excluded.total_followers, account_daily_stats.total_followers),
           import_file = excluded.import_file`,
        [ws, b.id, d.day, d.impressions, d.membersReached, d.newFollowers, d.totalFollowers, fileName],
      );
    }
  });
  const summary = { file: fileName, brand, posts: parsed.posts.length, days: parsed.daily.length, sheets: parsed.sheets };
  await audit(actor, "analytics.import", "brand", b.id, summary);
  return summary;
}

export interface BrandStats {
  brand: BrandSlug;
  posts: number;
  postsWithImpressions: number;
  medianImpressions: number | null;
  engagementRatePct: number | null;   // (reactions + comments + reposts) / impressions over posts that have both
  firstPost: string | null;
  lastPost: string | null;
  latestFollowers: number | null;
  latestFollowersDay: string | null;
}

/** Totals per brand over a period. Only counts what the exports contain. */
export async function brandStats(from: string, to: string): Promise<BrandStats[]> {
  const ws = await workspaceId();
  const rows = await q<{
    brand: BrandSlug; posts: number; with_impr: number; median: string | null; eng: string | null;
    first_post: string | null; last_post: string | null; followers: number | null; followers_day: string | null;
  }>(
    `select b.slug as brand,
       count(s.id)::int as posts,
       count(s.impressions)::int as with_impr,
       percentile_cont(0.5) within group (order by s.impressions) as median,
       case when sum(s.impressions) filter (where s.reactions is not null) > 0 then
         round(100.0 * sum(coalesce(s.reactions,0) + coalesce(s.comments,0) + coalesce(s.reposts,0)) filter (where s.impressions is not null and s.reactions is not null)
           / sum(s.impressions) filter (where s.reactions is not null), 2) end as eng,
       min(s.posted_at)::text as first_post, max(s.posted_at)::text as last_post,
       (select d.total_followers from account_daily_stats d where d.brand_id = b.id and d.total_followers is not null and d.day < $3 order by d.day desc limit 1) as followers,
       (select d.day::text from account_daily_stats d where d.brand_id = b.id and d.total_followers is not null and d.day < $3 order by d.day desc limit 1) as followers_day
     from brands b left join post_stats s on s.brand_id = b.id and s.posted_at >= $2 and s.posted_at < $3
     where b.workspace_id = $1 group by b.id, b.slug order by b.slug`,
    [ws, from, to],
  );
  return rows.map((r) => ({
    brand: r.brand, posts: r.posts, postsWithImpressions: r.with_impr,
    medianImpressions: r.median === null ? null : Math.round(Number(r.median)),
    engagementRatePct: r.eng === null ? null : Number(r.eng),
    firstPost: r.first_post, lastPost: r.last_post, latestFollowers: r.followers, latestFollowersDay: r.followers_day,
  }));
}

export async function topPosts(from: string, to: string, limit = 5) {
  const ws = await workspaceId();
  return q<{ brand: BrandSlug; post_url: string; posted_at: string; post_text: string | null; impressions: number | null; reactions: number | null; comments: number | null; content_code: string | null; category: string | null }>(
    `select b.slug as brand, s.post_url, s.posted_at::text, s.post_text, s.impressions, s.reactions, s.comments, i.content_code, i.category
     from post_stats s join brands b on b.id = s.brand_id left join content_items i on i.id = s.content_item_id
     where s.workspace_id = $1 and s.posted_at >= $2 and s.posted_at < $3 and s.impressions is not null
     order by s.impressions desc limit $4`,
    [ws, from, to, limit],
  );
}
