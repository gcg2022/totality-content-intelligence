/**
 * Operating schedule (Asia/Dubai). Provisional, editable from the dashboard later.
 * The worker turns these into jobs on a Postgres-backed queue (Step 3).
 */

export interface ScheduledJob {
  name: string;
  cron: string;           // evaluated in Asia/Dubai
  workflow: string;
  description: string;
}

export const TIMEZONE = "Asia/Dubai";

export const SCHEDULE: ScheduledJob[] = [
  { name: "deals-sync", cron: "30 5 * * *", workflow: "deals_sync", description: "Pull distressed deals from the website backend and re-check against DLD." },
  { name: "research-scan", cron: "0 6 * * *", workflow: "research_scan", description: "Scan registry sources, tag items by brand and angle, flag stale scheduled content." },
  { name: "publish-due", cron: "*/5 * * * *", workflow: "publisher", description: "Publish approved items whose time has come (skipped while publishing is paused)." },
  { name: "metrics-collect", cron: "0 */6 * * *", workflow: "collector", description: "Collect metrics at 24h, 72h, 7d and 30d after publication." },
  { name: "approval-digest", cron: "0 8 * * *", workflow: "alerts", description: "Daily: tell Ber on Telegram what is waiting for his approval." },
  { name: "weekly-report", cron: "30 8 * * 0", workflow: "reporter", description: "Sunday: last week's numbers and summary." },
  { name: "weekly-prep", cron: "0 9 * * 0", workflow: "planner", description: "Sunday: last week's report, next week's drafts and visuals, submit for approval." },
  { name: "deals-readout", cron: "0 7 * * 1", workflow: "writer_ber", description: "Monday: draft the weekly distressed deals readout for Ber's profile." },
  { name: "monthly-plan", cron: "0 9 25 * *", workflow: "planner", description: "25th: review strategy, research events, draft next month's calendar for approval." },
  { name: "month-end-report", cron: "0 10 1 * *", workflow: "reporter", description: "1st: reconcile last month's metrics and issue the monthly report." },
];
