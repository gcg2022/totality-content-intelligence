import { audit, one, q, workspaceId } from "../db";
import type { BrandSlug } from "../db/content";

/**
 * Leads are entered by hand (or later from WhatsApp, Calendly and the website
 * forms). When utm_content carries a content code, the lead is attributed to
 * that piece directly. Nothing is attributed by guesswork.
 */
export interface NewLead {
  brand?: BrandSlug | null;
  channel: "whatsapp" | "calendly" | "form" | "linkedin_dm" | "deal_signup" | "other";
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  qualified?: boolean | null;
  pipelineValueAed?: number | null;
  notes?: string | null;
}

export const CONTENT_CODE = /^(BER|TRE|TCA)-\d{4}-\d{2}-\d{3}$/;

export async function addLead(l: NewLead, actor: string) {
  const ws = await workspaceId();
  const lead = await one<{ id: string }>(
    `insert into leads (workspace_id, brand_id, channel, utm_source, utm_medium, utm_campaign, utm_content, qualified, pipeline_value_aed, notes)
     values ($1, (select id from brands where workspace_id = $1 and slug = $2), $3,$4,$5,$6,$7,$8,$9,$10) returning id`,
    [ws, l.brand ?? null, l.channel, l.utmSource ?? null, l.utmMedium ?? null, l.utmCampaign ?? null,
      l.utmContent?.trim().toUpperCase() || null, l.qualified ?? null, l.pipelineValueAed ?? null, l.notes ?? null],
  );
  let attributedTo: string | null = null;
  const code = l.utmContent?.trim().toUpperCase();
  if (code && CONTENT_CODE.test(code)) {
    const rows = await q<{ id: string }>(
      `insert into attributions (lead_id, content_item_id, kind)
       select $1, id, 'direct' from content_items where workspace_id = $2 and content_code = $3 returning content_item_id as id`,
      [lead.id, ws, code],
    );
    attributedTo = rows[0] ? code : null;
  }
  await audit(actor, "lead.add", "lead", lead.id, { channel: l.channel, attributedTo });
  return { id: lead.id, attributedTo };
}

export async function recentLeads(limit = 50) {
  const ws = await workspaceId();
  return q<{ id: string; created_at: string; brand: string | null; channel: string; utm_content: string | null; qualified: boolean | null; pipeline_value_aed: string | null; notes: string | null; attributed: string | null }>(
    `select l.id, l.created_at, b.slug as brand, l.channel, l.utm_content, l.qualified, l.pipeline_value_aed, l.notes,
       (select string_agg(i.content_code, ', ') from attributions a join content_items i on i.id = a.content_item_id where a.lead_id = l.id) as attributed
     from leads l left join brands b on b.id = l.brand_id where l.workspace_id = $1 order by l.created_at desc limit $2`,
    [ws, limit],
  );
}
