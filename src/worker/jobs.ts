import { q, workspaceId } from "../lib/db";
import { listItems } from "../lib/db/content";
import { FileDealSource } from "../lib/integrations/deals/source";
import { syncDeals, weeklyReadout } from "../lib/workflows/deals";
import { runItem } from "../lib/workflows/editor";
import { planMonth } from "../lib/workflows/planner";
import { publishDue } from "../lib/workflows/publish";
import { researchScan } from "../lib/workflows/research";
import { buildReport } from "../lib/workflows/reports";
import { notify } from "../lib/integrations/telegram";
import { nextDubaiMonth } from "./cron";

export type JobResult = { status: "succeeded" | "skipped"; detail: Record<string, unknown> };
type Handler = (now: Date) => Promise<JobResult>;

const ok = (detail: object): JobResult => ({ status: "succeeded", detail: detail as Record<string, unknown> });
const skip = (reason: string): JobResult => ({ status: "skipped", detail: { reason } });

/** Drafts and reviews the planned items for the next 8 days. */
async function weeklyPrep(now: Date): Promise<JobResult> {
  const to = new Date(now.getTime() + 8 * 86400000).toISOString();
  const items = (await listItems({ status: ["idea", "researching", "revision_requested"], from: now.toISOString(), to }))
    .filter((i) => i.category !== "deals_readout");
  const results: Record<string, string> = {};
  for (const i of items) {
    try { results[i.content_code] = (await runItem(i.id))?.route ?? "?"; }
    catch (e) { results[i.content_code] = `error: ${String(e).slice(0, 200)}`; if (String(e).includes("budget")) break; }
  }
  return ok({ drafted: items.length, results });
}

export const HANDLERS: Record<string, Handler> = {
  "deals-sync": async () => {
    const path = process.env.DEALS_IMPORT_PATH;
    if (!path) return skip("No deals source configured. Set DEALS_IMPORT_PATH until the website backend adapter exists.");
    return ok(await syncDeals(new FileDealSource(path)));
  },
  "research-scan": async () => ok(await researchScan()),
  "publish-due": async (now) => ok(await publishDue(undefined, now)),
  "metrics-collect": async () => skip("Metrics collection arrives with LinkedIn API access (Step 4)."),
  "weekly-prep": weeklyPrep,
  "deals-readout": async (now) => ok(await weeklyReadout(now)),
  "monthly-plan": async (now) => ok({ month: nextDubaiMonth(now), created: await planMonth(nextDubaiMonth(now)) }),
  "month-end-report": async (now) => {
    const r = await buildReport("monthly", now);
    await notify(`Monthly report for ${r.start.slice(0, 7)} is ready in the dashboard${r.narrative ? "" : " (numbers only)"}.`);
    return ok(r);
  },
  "weekly-report": async (now) => {
    const r = await buildReport("weekly", now);
    await notify(`Weekly report (${r.start} to ${r.end}) is ready in the dashboard${r.narrative ? "" : " (numbers only)"}.`);
    return ok(r);
  },
  "approval-digest": async () => {
    const waiting = await listItems({ status: ["awaiting_approval"] });
    const questions = await q<{ n: number }>("select count(*)::int as n from opinions o join workspaces w on w.id = o.workspace_id where w.slug = coalesce(current_setting('tci.workspace', true), 'totality') and o.status = 'asked'");
    if (!waiting.length && !questions[0].n) return skip("nothing waiting");
    const lines = waiting.slice(0, 10).map((i) => `${i.content_code}: ${i.working_title}`);
    const sent = await notify([`${waiting.length} waiting for your approval, ${questions[0].n} questions for you.`, ...lines].join("\n"));
    return ok({ waiting: waiting.length, questions: questions[0].n, telegram: sent });
  },
};

/**
 * Runs a job once for its slot. The unique (job, slot) row means a second
 * worker, or a restart in the same minute, cannot run it twice.
 */
export async function runJob(job: string, slot: Date, now = new Date()): Promise<JobResult | null> {
  const handler = HANDLERS[job];
  if (!handler) throw new Error(`Unknown job ${job}`);
  const ws = await workspaceId();
  const claimed = await q<{ id: string }>(
    "insert into job_runs (workspace_id, job, slot) values ($1,$2,$3) on conflict (workspace_id, job, slot) do nothing returning id",
    [ws, job, slot.toISOString()],
  );
  if (!claimed.length) return null;
  try {
    const res = await handler(now);
    await q("update job_runs set status = $2, detail = $3, finished_at = now() where id = $1", [claimed[0].id, res.status, JSON.stringify(res.detail)]);
    return res;
  } catch (e) {
    await q("update job_runs set status = 'failed', detail = $2, finished_at = now() where id = $1", [claimed[0].id, JSON.stringify({ error: String(e).slice(0, 2000) })]);
    await notify(`Job ${job} failed: ${String(e).slice(0, 300)}`);
    throw e;
  }
}
