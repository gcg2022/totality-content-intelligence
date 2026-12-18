# Workflows

Schedule: `src/worker/schedule.ts` (Asia/Dubai).

## Lifecycle

idea, researching, drafting, fact_checking, creative_production, awaiting_approval,
revision_requested, approved, scheduled, published, failed, performance_review, rejected.
Transitions and the approval-by-hash rule: `src/lib/content/lifecycle.ts`.

## Approval

Ber can approve one item, many items or a calendar. Calendar approval covers topics and
dates only. Each final version needs its own approval, and any edit after approval sends
it back. Publishing stops when `workspaces.publishing_paused` is true.

## Distressed deals (Ber's profile)

1. 05:30 sync deals (JSON/CSV export at `DEALS_IMPORT_PATH` until the backend adapter
   exists). A live deal missing from the feed is marked withdrawn.
2. Re-check each deal against DLD comparables; stale after 7 days.
3. Monday 07:00 readout (`src/lib/workflows/deals.ts`): needs at least 3 verified deals
   with an original price. Uses the planner's Monday slot or creates one for 08:30.
   Spotlights are not automated yet.
4. Card drawn from the numbers by code. Spotlight needs a Trakheesi permit.
5. Approval, publish with image, measure sign-ups and enquiries.

## Content pipeline (Step 3)

| When (Dubai) | Job | What happens |
|---|---|---|
| 25th, 09:00 | monthly-plan | `planner.ts`: slots from each brand's cadence (code), topics from Opus. Items start as `idea`. Ber's Mondays are kept for the deals readout. Runs once per brand per month. |
| Daily 06:00 | research-scan | `research.ts`: reads `feed_url` sources, stores new items once per URL, Haiku rates relevance and angles per brand. |
| Sunday 09:00 | weekly-prep | Drafts and reviews every item due in the next 8 days. |
| Daily 08:00 | approval-digest | Telegram message to Ber: items awaiting approval and open questions. |
| Sunday 08:30 | weekly-report | Last week (Mon to Sun) in numbers, plus a summary. |
| 1st, 10:00 | month-end-report | Last month, same method. |
| Every 5 min | publish-due | `publish.ts`: scheduled items whose time has come, only if the approved hash matches. Simulated until Ber's go-ahead. Articles and newsletters are left for manual posting. |

Draft then review (`editor.ts` `runItem`):
1. Writer drafts with the brief, research (wrapped as untrusted), approved facts and
   opinions, writing samples and recent hooks. Citations from sources the brand may
   not use, or news sources backing a number, are dropped before saving.
2. Questions for Ber become entries on the knowledge page. The body keeps a
   `[Ber: ...]` placeholder, which blocks approval until he fills it.
3. Lint runs on save. The editor reviews and its findings are stored as checks.
4. Any blocking finding sends it back to the writer once, with the findings. A
   placeholder for Ber is the exception: that draft goes to him.
5. Creative step (`creative.ts`): if the writer proposed a data card and every value on
   it is a figure the post cites, the card is drawn by code and attached as a new
   version (a text post becomes an image post). Otherwise text posts go straight to
   approval, and image posts wait for Ber to upload an image in the studio. Approval
   refuses a visual post without its image.

## Measurement (Step 4)

- Analytics: Ber uploads LinkedIn's .xlsx export per account. Columns are matched by
  name; the import lists the columns it ignored. Re-imports update in place and never
  wipe a number with a blank. Nothing is estimated.
- Leads: logged on the Leads page. A lead is credited to a post only when its
  `utm_content` is that post's content code.
- Reports: numbers are computed in SQL and stored with the report. The summary is
  written by Sonnet from those numbers; any number in it that is not in the data
  rejects it (one retry), and the report is kept as numbers only.

Each job runs at most once per scheduled minute (`job_runs`), so a restart or a second
worker cannot double-run it. Run one by hand: `npm run worker -- run research-scan`.
