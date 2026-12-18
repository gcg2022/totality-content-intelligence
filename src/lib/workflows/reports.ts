import { z } from "zod";
import { callStructured } from "../ai/claude";
import { DEFAULT_BUDGETS_USD, type Workflow } from "../ai/models";
import { renderPrompt } from "../ai/prompts";
import { one, q, workspaceId } from "../db";
import { lint } from "../editor/lint";
import { brandStats, topPosts } from "./analytics";

/**
 * Reports. All numbers are computed here, from the database. The reporter model
 * only writes the narrative, and a check rejects any narrative that contains a
 * number not present in the data.
 */

export type ReportKind = "weekly" | "monthly";

/** Period in Dubai dates: the last full week (Mon to Sun) or the last full month before `now`. */
export function reportPeriod(kind: ReportKind, now: Date): { start: string; end: string } {
  const d = new Date(now.getTime() + 4 * 3600000);
  const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  if (kind === "weekly") {
    const dow = (day.getUTCDay() + 6) % 7; // Monday = 0
    const thisMonday = new Date(day.getTime() - dow * 86400000);
    return { start: iso(new Date(thisMonday.getTime() - 7 * 86400000)), end: iso(thisMonday) };
  }
  const first = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
  const prev = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() - 1, 1));
  return { start: iso(prev), end: iso(first) };
}

/** Every number written in a text, normalised (commas and trailing zeros removed). */
export function numbersIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []) {
    const n = Number(m.replace(/,/g, ""));
    if (Number.isFinite(n)) out.add(String(n));
  }
  return out;
}

/** Numbers in the narrative that the data does not contain. */
export function unsupportedNumbers(narrative: string, data: unknown): string[] {
  const allowed = numbersIn(JSON.stringify(data));
  return [...numbersIn(narrative)].filter((n) => !allowed.has(n));
}

export async function reportData(kind: ReportKind, start: string, end: string) {
  const ws = await workspaceId();
  const from = `${start}T00:00:00+04:00`;
  const to = `${end}T00:00:00+04:00`;
  const pipeline = await q<{ brand: string; planned: number; awaiting: number; approved: number; published_simulated: number; published_live: number; rejected: number }>(
    `select b.slug as brand,
       count(*) filter (where i.scheduled_for >= $2 and i.scheduled_for < $3)::int as planned,
       count(*) filter (where i.status = 'awaiting_approval')::int as awaiting,
       (select count(*) from approvals a join content_items x on x.id = a.content_item_id where x.brand_id = b.id and a.decision = 'approved' and a.decided_at >= $2 and a.decided_at < $3)::int as approved,
       (select count(*) from publications p join content_items x on x.id = p.content_item_id where x.brand_id = b.id and p.method = 'simulated' and p.published_at >= $2 and p.published_at < $3)::int as published_simulated,
       (select count(*) from publications p join content_items x on x.id = p.content_item_id where x.brand_id = b.id and p.method in ('api','manual') and p.published_at >= $2 and p.published_at < $3)::int as published_live,
       (select count(*) from approvals a join content_items x on x.id = a.content_item_id where x.brand_id = b.id and a.decision = 'rejected' and a.decided_at >= $2 and a.decided_at < $3)::int as rejected
     from brands b left join content_items i on i.brand_id = b.id where b.workspace_id = $1 group by b.id, b.slug order by b.slug`,
    [ws, from, to],
  );
  const leads = await q<{ brand: string | null; channel: string; leads: number; qualified: number; attributed: number }>(
    `select b.slug as brand, l.channel, count(*)::int as leads, count(*) filter (where l.qualified)::int as qualified,
       count(*) filter (where exists (select 1 from attributions a where a.lead_id = l.id))::int as attributed
     from leads l left join brands b on b.id = l.brand_id where l.workspace_id = $1 and l.created_at >= $2 and l.created_at < $3
     group by b.slug, l.channel order by b.slug, l.channel`,
    [ws, from, to],
  );
  const spend = await q<{ workflow: Workflow; usd: string; runs: number; skipped: number }>(
    `select workflow, coalesce(sum(cost_usd), 0)::text as usd, count(*)::int as runs, count(*) filter (where status = 'skipped_budget')::int as skipped
     from agent_runs where workspace_id = $1 and started_at >= $2 and started_at < $3 group by workflow order by workflow`,
    [ws, from, to],
  );
  const coverage = await one<{ first: string | null; last: string | null }>(
    "select min(posted_at)::text as first, max(posted_at)::text as last from post_stats where workspace_id = $1", [ws],
  );
  const questions = await one<{ n: number }>("select count(*)::int as n from opinions where workspace_id = $1 and status = 'asked'", [ws]);
  return {
    kind, period: { start, end_exclusive: end, timezone: "Asia/Dubai" },
    pipeline,
    linkedin: {
      source: "LinkedIn analytics exports imported by Ber",
      export_coverage: coverage,
      by_brand: await brandStats(start, end),
      top_posts: (await topPosts(start, end)).map((p) => ({ ...p, post_text: p.post_text?.slice(0, 140) ?? null })),
    },
    leads,
    ai_spend_usd: spend.map((s) => ({ workflow: s.workflow, usd: Number(Number(s.usd).toFixed(2)), runs: s.runs, skipped_for_budget: s.skipped, monthly_budget_usd: DEFAULT_BUDGETS_USD[s.workflow] ?? null })),
    open_questions_for_ber: questions.n,
  };
}

export const NarrativeSchema = z.object({
  actions: z.array(z.string()).max(3),
  what_happened: z.string(),
  what_worked: z.string(),
  next_week_or_month: z.string(),
});

export function narrativeText(n: z.infer<typeof NarrativeSchema>): string {
  return [
    n.actions.length ? `For you\n${n.actions.map((a) => `- ${a}`).join("\n")}` : null,
    `What happened\n${n.what_happened}`,
    `What worked\n${n.what_worked}`,
    `Next\n${n.next_week_or_month}`,
  ].filter(Boolean).join("\n\n");
}

/**
 * Builds and stores a report. The numbers are saved even when the narrative
 * cannot be written (no API key, budget reached, or a number check failed).
 */
export async function buildReport(kind: ReportKind, now = new Date()) {
  const { start, end } = reportPeriod(kind, now);
  const data = await reportData(kind, start, end);
  let narrative: string | null = null;
  let note: string | null = null;
  try {
    for (let attempt = 0; attempt < 2 && !narrative; attempt++) {
      const out = await callStructured({
        workflow: "reporter",
        system: renderPrompt("reporter"),
        user: `Write the ${kind} report.${note ? `\n\nYour last attempt used numbers not in the data: ${note}. Use only numbers from the data.` : ""}\n\n## Data\n\`\`\`json\n${JSON.stringify(data, null, 2)}\n\`\`\``,
        schema: NarrativeSchema,
        estimateUsd: 0.1,
      });
      const text = narrativeText(out);
      const bad = unsupportedNumbers(text, data);
      const blocking = lint({ body: text, brand: "ber", citedFigures: [] }).filter((f) => f.severity === "blocking" && f.check !== "uncited_figures");
      if (bad.length) note = bad.join(", ");
      else if (blocking.length) note = blocking.map((b) => b.check).join(", ");
      else { narrative = text; note = null; }
    }
  } catch (e) {
    note = String(e).slice(0, 300);
  }
  const ws = await workspaceId();
  const row = await one<{ id: string }>(
    `insert into reports (workspace_id, kind, period_start, period_end, data, narrative) values ($1,$2,$3,$4,$5,$6)
     on conflict (workspace_id, kind, period_start) do update set data = excluded.data, narrative = excluded.narrative, created_at = now()
     returning id`,
    [ws, kind, start, end, JSON.stringify(data), narrative],
  );
  return { id: row.id, kind, start, end, narrative: !!narrative, note };
}

export async function listReports(limit = 20) {
  const ws = await workspaceId();
  return q<{ id: string; kind: ReportKind; period_start: string; period_end: string; narrative: string | null; data: Awaited<ReturnType<typeof reportData>>; created_at: string }>(
    "select id, kind, period_start::text, period_end::text, narrative, data, created_at from reports where workspace_id = $1 order by period_start desc, kind limit $2",
    [ws, limit],
  );
}
