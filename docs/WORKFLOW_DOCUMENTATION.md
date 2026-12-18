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

1. 05:30 sync deals from the website backend; drop sold and withdrawn.
2. Re-check each deal against DLD comparables; stale after 7 days.
3. Monday readout and weekly spotlight drafted per `prompts/deals.md`.
4. Card drawn from the numbers by code. Spotlight needs a Trakheesi permit.
5. Approval, publish with image, measure sign-ups and enquiries.
