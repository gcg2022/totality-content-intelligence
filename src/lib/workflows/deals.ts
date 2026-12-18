import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { one, q, workspaceId, audit } from "../db";
import { createItem, listItems } from "../db/content";
import { buildReadout, discountPct, readoutCardSvg, type Deal, type Readout } from "../integrations/deals/readout";
import type { DealSource } from "../integrations/deals/source";
import { runItem } from "./editor";

/**
 * Distressed deals stream (Ber's profile, post + image, decided 2026-12-18).
 * Sync stores the deals; the Monday readout turns them into a draft with a card
 * drawn by code from the same numbers the text cites.
 */

export async function syncDeals(source: DealSource) {
  const ws = await workspaceId();
  const deals = await source.fetch();
  const ids: string[] = [];
  for (const d of deals) {
    ids.push(d.externalId);
    const raw = d as Deal & { project?: string | null };
    await q(
      `insert into deals (workspace_id, external_id, area, project, property_type, bedrooms, size_sqft, asking_aed, original_aed,
         discount_pct, dld_verified, dld_checked_at, trakheesi_permit, status, listed_at, raw, synced_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, case when $11 then now() end, $12,$13,$14,$15, now())
       on conflict (workspace_id, external_id) do update set area = excluded.area, project = excluded.project,
         property_type = excluded.property_type, bedrooms = excluded.bedrooms, size_sqft = excluded.size_sqft,
         asking_aed = excluded.asking_aed, original_aed = excluded.original_aed, discount_pct = excluded.discount_pct,
         dld_verified = excluded.dld_verified, dld_checked_at = case when excluded.dld_verified then now() else deals.dld_checked_at end,
         trakheesi_permit = excluded.trakheesi_permit, status = excluded.status, listed_at = excluded.listed_at,
         raw = excluded.raw, synced_at = now()`,
      [ws, d.externalId, d.area, raw.project ?? null, d.propertyType, d.bedrooms ?? null, d.sizeSqft ?? null, d.askingAed,
        d.originalAed ?? null, discountPct(d), d.dldVerified, d.trakheesiPermit ?? null, d.status, d.listedAt ?? null, JSON.stringify(d)],
    );
  }
  // a live deal missing from the feed is no longer on offer
  const gone = await q(
    "update deals set status = 'withdrawn', synced_at = now() where workspace_id = $1 and status = 'live' and not (external_id = any($2::text[])) returning id",
    [ws, ids],
  );
  await audit("agent:deals", "deals.sync", null, null, { source: source.name, received: deals.length, withdrawn: gone.length });
  return { received: deals.length, withdrawn: gone.length };
}

export async function liveDeals(): Promise<Deal[]> {
  const ws = await workspaceId();
  const rows = await q<{ external_id: string; area: string; property_type: string; bedrooms: number | null; size_sqft: string | null;
    asking_aed: string; original_aed: string | null; dld_verified: boolean; trakheesi_permit: string | null; status: Deal["status"]; listed_at: string | null }>(
    "select * from deals where workspace_id = $1 and status = 'live'", [ws],
  );
  return rows.map((r) => ({
    externalId: r.external_id, area: r.area, propertyType: r.property_type, bedrooms: r.bedrooms,
    sizeSqft: r.size_sqft ? Number(r.size_sqft) : null, askingAed: Number(r.asking_aed),
    originalAed: r.original_aed ? Number(r.original_aed) : null, dldVerified: r.dld_verified,
    trakheesiPermit: r.trakheesi_permit, status: r.status, listedAt: r.listed_at,
  }));
}

export function renderPng(svg: string): Buffer {
  return new Resvg(svg, { fitTo: { mode: "width", value: 1200 }, font: { loadSystemFonts: true, defaultFontFamily: "Inter" } }).render().asPng();
}

/** Local storage for now; object storage when hosting is set up. */
export function storeAsset(name: string, bytes: Buffer, root = process.env.STORAGE_DIR ?? "storage"): string {
  const dir = join(root, "assets");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  writeFileSync(path, bytes);
  return path;
}

/** Readouts below this many usable deals say too little to publish. */
export const MIN_DEALS_FOR_READOUT = 3;

export function readoutContext(r: Readout, weekLabel: string): string {
  return [
    "## Distressed deals data (internal source key: totality_deals)",
    `Week: ${weekLabel}. Every number in the post must come from this block and be cited to totality_deals with period "${weekLabel}".`,
    "No single unit may be identifiable in a readout: no unit numbers, no building plus floor plus size combinations.",
    "The image card already shows these numbers. Write the post so the text and the card agree.",
    "```json",
    JSON.stringify({
      live_deals: r.liveCount, verified_with_original_price: r.usedCount, median_discount_pct: r.medianDiscountPct,
      min_discount_pct: r.minDiscountPct, max_discount_pct: r.maxDiscountPct, top_areas: r.topAreas,
      standout: r.standout && { area: r.standout.area, property_type: r.standout.propertyType, bedrooms: r.standout.bedrooms, discount_pct: r.standout.discountPct },
    }, null, 2),
    "```",
  ].join("\n");
}

/**
 * Monday readout: build the numbers, draw the card, then draft and review the
 * post on Ber's profile. Uses the planned deals_readout slot for the week if
 * there is one, otherwise creates it for 08:30 Dubai time today.
 */
export async function weeklyReadout(now = new Date()) {
  const readout = buildReadout(await liveDeals());
  if (readout.usedCount < MIN_DEALS_FOR_READOUT) {
    return { skipped: `only ${readout.usedCount} verified deals with an original price; need ${MIN_DEALS_FOR_READOUT}` };
  }
  const dubai = new Date(now.getTime() + 4 * 3600000);
  const day = dubai.toISOString().slice(0, 10);
  const weekLabel = `week of ${new Date(day).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}`;

  const weekEnd = new Date(new Date(day).getTime() + 7 * 86400000).toISOString();
  const planned = (await listItems({ brand: "ber", status: ["idea"], from: new Date(new Date(day).getTime() - 4 * 3600000).toISOString(), to: weekEnd }))
    .find((i) => i.category === "deals_readout");
  const item = planned ?? await createItem({
    brand: "ber", format: "image", category: "deals_readout", workingTitle: `Distressed deals readout, ${weekLabel}`,
    scheduledFor: `${day}T04:30:00.000Z`, campaignCode: "distressed-deals", funnelStage: "conversion",
    destinationUrl: "https://totalityestates.com/distress-deals-dubai/",
  }, "agent:deals");

  const png = renderPng(readoutCardSvg(readout, { weekLabel, source: "Totality Real Estate distressed deals" }));
  const path = storeAsset(`${item.content_code}-readout.png`, png);
  const ws = await workspaceId();
  const asset = await one<{ id: string }>(
    `insert into assets (workspace_id, brand_id, kind, storage_path, width, height, alt_text, generator, ai_generated)
     select $1, b.id, 'card', $2, 1200, 1200, $3, 'template:deals-readout', false from brands b where b.workspace_id = $1 and b.slug = 'ber' returning id`,
    [ws, path, `Card: ${readout.usedCount} verified distressed deals in Dubai, median discount ${readout.medianDiscountPct}%`],
  );
  const result = await runItem(item.id, { extraContext: readoutContext(readout, weekLabel), assetIds: [asset.id] });
  return { itemId: item.id, code: item.content_code, asset: path, route: result?.route };
}
