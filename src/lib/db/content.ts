import { audit, one, q, tx, workspaceId } from "./index";
import { contentCode, contentHash, isApprovedAsIs, onNewVersion, transition, type Status } from "../content/lifecycle";
import { isBlocked, lint, type Finding } from "../editor/lint";

export type BrandSlug = "ber" | "tre" | "tca";

export interface ItemRow {
  id: string;
  content_code: string;
  brand: BrandSlug;
  brand_name: string;
  format: string;
  category: string;
  working_title: string;
  hook: string | null;
  target_audience: string | null;
  audience_problem: string | null;
  key_message: string | null;
  business_objective: string | null;
  funnel_stage: string | null;
  visual_concept: string | null;
  cta: string | null;
  destination_url: string | null;
  scheduled_for: string | null;
  status: Status;
  approved_version_hash: string | null;
  current_hash: string | null;
  body: string | null;
  headline: string | null;
  version: number | null;
  deal_id: string | null;
  blocking_checks: number;
  updated_at: string;
}

const ITEM_SELECT = `
  select i.id, i.content_code, b.slug as brand, b.name as brand_name, i.format, i.category, i.working_title,
         i.hook, i.target_audience, i.audience_problem, i.key_message, i.business_objective, i.funnel_stage,
         i.visual_concept, i.cta, i.destination_url, i.scheduled_for, i.status, i.approved_version_hash,
         v.content_hash as current_hash, v.body, v.headline, v.version, i.deal_id, i.updated_at,
         coalesce((select count(*) from editorial_checks c where c.content_version_id = v.id and c.severity = 'blocking' and not c.passed), 0)::int as blocking_checks
  from content_items i
  join brands b on b.id = i.brand_id
  left join content_versions v on v.id = i.current_version_id`;

export interface NewItem {
  brand: BrandSlug;
  format: "text" | "image" | "multi_image" | "document" | "video" | "link" | "article" | "newsletter";
  category: string;
  workingTitle: string;
  hook?: string;
  targetAudience?: string;
  audienceProblem?: string;
  keyMessage?: string;
  businessObjective?: string;
  funnelStage?: "awareness" | "consideration" | "conversion" | "relationship";
  visualConcept?: string;
  cta?: string;
  destinationUrl?: string;
  scheduledFor?: string | null;
  dealId?: string | null;
  campaignCode?: string;
}

export async function createItem(n: NewItem, actor = "agent:planner"): Promise<ItemRow> {
  const ws = await workspaceId();
  const when = n.scheduledFor ? new Date(n.scheduledFor) : new Date();
  const id = await tx(async (c) => {
    const brand = await c.query<{ id: string }>("select id from brands where workspace_id = $1 and slug = $2", [ws, n.brand]);
    if (!brand.rows[0]) throw new Error(`Unknown brand ${n.brand}`);
    // serialise code allocation per brand
    await c.query("select pg_advisory_xact_lock(hashtext($1))", [`code:${ws}:${n.brand}`]);
    const prefix = contentCode(n.brand, when, 0).slice(0, -3);
    const seq = await c.query<{ n: number }>(
      "select count(*)::int as n from content_items where workspace_id = $1 and content_code like $2",
      [ws, `${prefix}%`],
    );
    const code = contentCode(n.brand, when, seq.rows[0].n + 1);
    let campaignId: string | null = null;
    if (n.campaignCode) {
      const camp = await c.query<{ id: string }>(
        `insert into campaigns (workspace_id, code, name) values ($1, $2, $2)
         on conflict (workspace_id, code) do update set code = excluded.code returning id`,
        [ws, n.campaignCode],
      );
      campaignId = camp.rows[0].id;
    }
    const res = await c.query<{ id: string }>(
      `insert into content_items (workspace_id, content_code, brand_id, campaign_id, format, category, working_title, hook,
         target_audience, audience_problem, key_message, business_objective, funnel_stage, visual_concept, cta,
         destination_url, scheduled_for, deal_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) returning id`,
      [ws, code, brand.rows[0].id, campaignId, n.format, n.category, n.workingTitle, n.hook ?? null, n.targetAudience ?? null,
        n.audienceProblem ?? null, n.keyMessage ?? null, n.businessObjective ?? null, n.funnelStage ?? null,
        n.visualConcept ?? null, n.cta ?? null, n.destinationUrl ?? null, n.scheduledFor ?? null, n.dealId ?? null],
    );
    return res.rows[0].id;
  });
  await audit(actor, "content.create", "content_item", id, { title: n.workingTitle });
  return getItem(id);
}

export async function getItem(id: string): Promise<ItemRow> {
  return one<ItemRow>(`${ITEM_SELECT} where i.id = $1`, [id]);
}

export async function listItems(filter: { status?: Status[]; brand?: BrandSlug; from?: string; to?: string } = {}): Promise<ItemRow[]> {
  const ws = await workspaceId();
  const where = ["i.workspace_id = $1"];
  const params: unknown[] = [ws];
  if (filter.status?.length) { params.push(filter.status); where.push(`i.status = any($${params.length}::content_status[])`); }
  if (filter.brand) { params.push(filter.brand); where.push(`b.slug = $${params.length}`); }
  if (filter.from) { params.push(filter.from); where.push(`i.scheduled_for >= $${params.length}`); }
  if (filter.to) { params.push(filter.to); where.push(`i.scheduled_for < $${params.length}`); }
  return q<ItemRow>(`${ITEM_SELECT} where ${where.join(" and ")} order by i.scheduled_for nulls last, i.content_code`, params);
}

export interface CitationInput { sourceKey: string; claim: string; figure?: string; periodCovered?: string; researchItemId?: string }

export interface VersionInput {
  body: string;
  headline?: string | null;
  assetIds?: string[];
  citations?: CitationInput[];
}

/**
 * Saves a new version, runs the deterministic checks, and applies the
 * re-approval rule. Returns the findings so callers can route the draft.
 */
export async function saveVersion(itemId: string, v: VersionInput, author: string): Promise<{ version: number; findings: Finding[] }> {
  const item = await getItem(itemId);
  let permit: string | null = null;
  if (item.deal_id) {
    const deal = await one<{ trakheesi_permit: string | null }>("select trakheesi_permit from deals where id = $1", [item.deal_id]);
    permit = deal.trakheesi_permit;
  }
  const findings = lint({
    body: [v.headline, v.body].filter(Boolean).join("\n"),
    brand: item.brand,
    citedFigures: (v.citations ?? []).map((c) => c.figure).filter((f): f is string => !!f),
    promotesSpecificProperty: item.category === "deal_spotlight",
    trakheesiPermit: permit,
  });
  const hash = contentHash({ body: v.body, headline: v.headline, assetIds: v.assetIds });
  const next = onNewVersion(
    { status: item.status, approvedVersionHash: item.approved_version_hash, currentVersionHash: item.current_hash },
    hash,
  );

  const version = await tx(async (c) => {
    const ver = await c.query<{ n: number }>("select coalesce(max(version), 0) + 1 as n from content_versions where content_item_id = $1", [itemId]);
    const n = ver.rows[0].n;
    const ins = await c.query<{ id: string }>(
      `insert into content_versions (content_item_id, version, body, headline, asset_ids, content_hash, author)
       values ($1,$2,$3,$4,$5,$6,$7) returning id`,
      [itemId, n, v.body, v.headline ?? null, v.assetIds ?? [], hash, author],
    );
    const versionId = ins.rows[0].id;
    for (const f of findings) {
      await c.query(
        "insert into editorial_checks (content_version_id, check_name, severity, passed, detail) values ($1,$2,$3,false,$4)",
        [versionId, f.check, f.severity, f.detail],
      );
    }
    for (const cit of v.citations ?? []) {
      await c.query(
        `insert into content_citations (content_version_id, source_id, research_item_id, claim, figure, period_covered)
         select $1, s.id, $2, $3, $4, $5 from sources s join content_items i on i.workspace_id = s.workspace_id
         where i.id = $6 and s.key = $7`,
        [versionId, cit.researchItemId ?? null, cit.claim, cit.figure ?? null, cit.periodCovered ?? null, itemId, cit.sourceKey],
      );
    }
    await c.query(
      "update content_items set current_version_id = $2, status = $3, updated_at = now() where id = $1",
      [itemId, versionId, next.status],
    );
    return n;
  });
  await audit(author, "content.version", "content_item", itemId, { version, hash, blocked: isBlocked(findings) });
  return { version, findings };
}

export async function getVersions(itemId: string) {
  return q<{ id: string; version: number; body: string; headline: string | null; author: string; content_hash: string; created_at: string }>(
    "select id, version, body, headline, author, content_hash, created_at from content_versions where content_item_id = $1 order by version desc",
    [itemId],
  );
}

export async function getChecks(itemId: string) {
  return q<{ check_name: string; severity: string; detail: string | null }>(
    `select c.check_name, c.severity, c.detail from editorial_checks c
     join content_items i on i.current_version_id = c.content_version_id where i.id = $1
     order by case c.severity when 'blocking' then 0 when 'warning' then 1 else 2 end`,
    [itemId],
  );
}

export async function getCitations(itemId: string) {
  return q<{ source: string; tier: string; claim: string; figure: string | null; period_covered: string | null; url: string | null }>(
    `select s.name as source, s.tier, c.claim, c.figure, c.period_covered, s.url from content_citations c
     join sources s on s.id = c.source_id
     join content_items i on i.current_version_id = c.content_version_id where i.id = $1`,
    [itemId],
  );
}

export async function getApprovals(itemId: string) {
  return q<{ decision: string; scope: string; decided_by: string; feedback: string | null; decided_at: string }>(
    "select decision, scope, decided_by, feedback, decided_at from approvals where content_item_id = $1 order by decided_at desc",
    [itemId],
  );
}

async function moveTo(itemId: string, to: Status, actor: string) {
  const item = await getItem(itemId);
  const next = transition(
    { status: item.status, approvedVersionHash: item.approved_version_hash, currentVersionHash: item.current_hash },
    to,
  );
  await q("update content_items set status = $2, updated_at = now() where id = $1", [itemId, next.status]);
  await audit(actor, `content.${to}`, "content_item", itemId);
}

export async function advance(itemId: string, to: Status, actor: string) {
  await moveTo(itemId, to, actor);
}

/** Final approval of the exact current version. */
export async function approve(itemId: string, actor: string, feedback?: string) {
  const item = await getItem(itemId);
  if (item.status !== "awaiting_approval") throw new Error(`Only items awaiting approval can be approved (status: ${item.status})`);
  if (!item.current_hash) throw new Error("Nothing to approve: no draft yet");
  if (item.blocking_checks > 0) throw new Error("This version has blocking editorial checks. Fix them first.");
  if (["image", "multi_image", "document", "video"].includes(item.format) && (await getAssets(itemId)).length === 0) {
    throw new Error(`A ${item.format} post needs its visual attached before approval.`);
  }
  await tx(async (c) => {
    await c.query(
      `insert into approvals (content_item_id, content_version_id, content_hash, decision, scope, decided_by, feedback)
       select id, current_version_id, $2, 'approved', 'final', $3, $4 from content_items where id = $1`,
      [itemId, item.current_hash, actor, feedback ?? null],
    );
    await c.query("update content_items set status = 'approved', approved_version_hash = $2, updated_at = now() where id = $1", [itemId, item.current_hash]);
  });
  await audit(actor, "content.approve", "content_item", itemId, { hash: item.current_hash });
}

export async function decide(itemId: string, decision: "rejected" | "revision_requested", actor: string, feedback: string) {
  const item = await getItem(itemId);
  await tx(async (c) => {
    if (item.current_hash) {
      await c.query(
        `insert into approvals (content_item_id, content_version_id, content_hash, decision, scope, decided_by, feedback)
         select id, current_version_id, $2, $3, 'final', $4, $5 from content_items where id = $1`,
        [itemId, item.current_hash, decision, actor, feedback],
      );
    }
  });
  await moveTo(itemId, decision === "rejected" ? "rejected" : "revision_requested", actor);
  await q(
    "insert into audit_log (workspace_id, actor, action, entity, entity_id, detail) select workspace_id, $2, 'content.feedback', 'content_item', id, $3 from content_items where id = $1",
    [itemId, actor, JSON.stringify({ feedback })],
  );
}

export async function reschedule(itemId: string, when: string, actor: string) {
  await q("update content_items set scheduled_for = $2, updated_at = now() where id = $1", [itemId, when]);
  await audit(actor, "content.reschedule", "content_item", itemId, { when });
}

export async function schedule(itemId: string, actor: string) {
  const item = await getItem(itemId);
  if (!item.scheduled_for) throw new Error("Set a publication date first");
  if (!isApprovedAsIs({ status: item.status, approvedVersionHash: item.approved_version_hash, currentVersionHash: item.current_hash })) {
    throw new Error("The current version is not the approved version");
  }
  await moveTo(itemId, "scheduled", actor);
}

export async function publishingPaused(): Promise<boolean> {
  const ws = await workspaceId();
  const row = await one<{ publishing_paused: boolean }>("select publishing_paused from workspaces where id = $1", [ws]);
  return row.publishing_paused;
}

export async function setPublishingPaused(paused: boolean, actor: string) {
  const ws = await workspaceId();
  await q("update workspaces set publishing_paused = $2 where id = $1", [ws, paused]);
  await audit(actor, paused ? "publishing.pause" : "publishing.resume", "workspace", ws);
}

/** Current citations in the shape saveVersion takes, so edits keep them. */
export async function getCitationInputs(itemId: string): Promise<CitationInput[]> {
  const rows = await q<{ key: string; claim: string; figure: string | null; period_covered: string | null; research_item_id: string | null }>(
    `select s.key, c.claim, c.figure, c.period_covered, c.research_item_id from content_citations c
     join sources s on s.id = c.source_id
     join content_items i on i.current_version_id = c.content_version_id where i.id = $1`,
    [itemId],
  );
  return rows.map((r) => ({
    sourceKey: r.key, claim: r.claim, figure: r.figure ?? undefined,
    periodCovered: r.period_covered ?? undefined, researchItemId: r.research_item_id ?? undefined,
  }));
}

/** Images attached to the current version, in order. */
export async function getAssets(itemId: string) {
  return q<{ id: string; kind: string; storage_path: string; alt_text: string | null; generator: string | null; ai_generated: boolean }>(
    `select a.id, a.kind, a.storage_path, a.alt_text, a.generator, a.ai_generated
     from content_items i join content_versions v on v.id = i.current_version_id
     cross join lateral unnest(v.asset_ids) with ordinality as x(asset_id, n)
     join assets a on a.id = x.asset_id where i.id = $1 order by x.n`,
    [itemId],
  );
}
