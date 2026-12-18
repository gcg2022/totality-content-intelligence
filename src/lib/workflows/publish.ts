import { q, audit } from "../db";
import { advance, listItems, publishingPaused } from "../db/content";
import { isApprovedAsIs } from "../content/lifecycle";
import { API_UNSUPPORTED, SimulatedPublisher, type LinkedInFormat, type Publisher } from "../integrations/linkedin/publisher";

/**
 * Publishes approved items whose time has come. While PUBLISHING_MODE is
 * "simulated" (the default, and the only mode until Ber's written go-ahead and
 * LinkedIn API approval) nothing reaches LinkedIn: each result is stored with
 * method "simulated".
 */
export function publisherFromEnv(): Publisher {
  const mode = process.env.PUBLISHING_MODE ?? "simulated";
  if (mode !== "simulated") throw new Error(`PUBLISHING_MODE=${mode} is not available yet. Only "simulated" exists.`);
  return new SimulatedPublisher();
}

export async function publishDue(publisher: Publisher = publisherFromEnv(), now = new Date()) {
  if (await publishingPaused()) return { paused: true, published: 0, skipped: [] as string[] };
  const due = await listItems({ status: ["scheduled"], to: now.toISOString() });
  let published = 0;
  const skipped: string[] = [];
  for (const item of due) {
    if (API_UNSUPPORTED.includes(item.format as LinkedInFormat)) { skipped.push(`${item.content_code}: ${item.format} is published by hand`); continue; }
    if (!isApprovedAsIs({ status: "approved", approvedVersionHash: item.approved_version_hash, currentVersionHash: item.current_hash })) {
      await advance(item.id, "awaiting_approval", "agent:publisher");
      skipped.push(`${item.content_code}: changed since approval, sent back`);
      continue;
    }
    const [ctx] = await q<{ version_id: string; account_id: string | null; account_urn: string | null; paths: string[] }>(
      `select v.id as version_id, a.id as account_id, a.external_id as account_urn,
              coalesce((select array_agg(s.storage_path) from assets s where s.id = any(v.asset_ids)), '{}') as paths
       from content_items i join content_versions v on v.id = i.current_version_id
       left join lateral (select id, external_id from accounts where brand_id = i.brand_id and platform like 'linkedin%' order by created_at limit 1) a on true
       where i.id = $1`,
      [item.id],
    );
    if (!ctx.account_id) { skipped.push(`${item.content_code}: no LinkedIn account set up for ${item.brand}`); continue; }
    const key = `${item.content_code}:${item.current_hash}`;
    const claimed = await q(
      `insert into publications (content_item_id, content_version_id, account_id, method, idempotency_key)
       values ($1,$2,$3,'simulated',$4)
       on conflict (idempotency_key) do update set error = null
         where publications.published_at is null and publications.error is not null  -- retry after a failure only
       returning id`,
      [item.id, ctx.version_id, ctx.account_id, key],
    );
    if (!claimed.length) { skipped.push(`${item.content_code}: already published`); continue; }
    try {
      const res = await publisher.publish({
        idempotencyKey: key, accountUrn: ctx.account_urn ?? `pending:${item.brand}`, format: item.format as LinkedInFormat,
        commentary: item.body ?? "", assetPaths: ctx.paths,
      });
      await q("update publications set method = $2, external_post_id = $3, external_url = $4, published_at = $5 where idempotency_key = $1",
        [key, res.method, res.externalPostId, res.externalUrl, res.publishedAt]);
      await advance(item.id, "published", "agent:publisher");
      await audit("agent:publisher", "content.publish", "content_item", item.id, { method: res.method, key });
      published++;
    } catch (e) {
      await q("update publications set error = $2 where idempotency_key = $1", [key, String(e).slice(0, 1000)]);
      await advance(item.id, "failed", "agent:publisher");
      skipped.push(`${item.content_code}: ${String(e)}`);
    }
  }
  return { paused: false, published, skipped };
}
