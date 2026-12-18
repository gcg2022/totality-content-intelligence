import { createHash } from "node:crypto";

/**
 * Content lifecycle. Mirrors the content_status enum in
 * supabase/migrations/0001_init.sql.
 *
 * Two rules matter most:
 *  1. Nothing reaches "scheduled" or "published" without a final approval of the
 *     exact version (by content hash). Approving a calendar is not that.
 *  2. Any material change to an approved version sends it back for approval.
 */

export const STATUSES = [
  "idea", "researching", "drafting", "fact_checking", "creative_production",
  "awaiting_approval", "revision_requested", "approved", "scheduled",
  "published", "failed", "performance_review", "rejected",
] as const;
export type Status = (typeof STATUSES)[number];

const TRANSITIONS: Record<Status, Status[]> = {
  idea: ["researching", "rejected"],
  researching: ["drafting", "rejected"],
  drafting: ["fact_checking", "rejected"],
  fact_checking: ["drafting", "creative_production", "rejected"],
  creative_production: ["awaiting_approval", "drafting"],
  awaiting_approval: ["approved", "revision_requested", "rejected"],
  revision_requested: ["drafting"],
  approved: ["scheduled", "awaiting_approval", "rejected"],
  scheduled: ["published", "failed", "awaiting_approval", "approved"],
  published: ["performance_review"],
  failed: ["scheduled", "awaiting_approval"],
  performance_review: [],
  rejected: [],
};

export interface VersionContent {
  body: string;
  headline?: string | null;
  assetIds?: string[];
}

/** Hash of everything the reader sees. Asset order does not matter. */
export function contentHash(v: VersionContent): string {
  const canonical = JSON.stringify({
    body: v.body.replace(/\r\n/g, "\n").trim(),
    headline: (v.headline ?? "").trim(),
    assets: [...(v.assetIds ?? [])].sort(),
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export class TransitionError extends Error {}

export interface ItemState {
  status: Status;
  approvedVersionHash: string | null;
  currentVersionHash: string | null;
}

export function canTransition(from: Status, to: Status): boolean {
  return TRANSITIONS[from].includes(to);
}

export function transition(item: ItemState, to: Status): ItemState {
  if (!canTransition(item.status, to)) {
    throw new TransitionError(`Cannot move from ${item.status} to ${to}`);
  }
  if ((to === "scheduled" || to === "published") && !isApprovedAsIs(item)) {
    throw new TransitionError(`Cannot move to ${to}: current version is not the approved version`);
  }
  return { ...item, status: to };
}

export function isApprovedAsIs(item: ItemState): boolean {
  return item.approvedVersionHash !== null && item.approvedVersionHash === item.currentVersionHash;
}

/** Called whenever a new version is saved on an item. */
export function onNewVersion(item: ItemState, newHash: string): ItemState {
  const changed = newHash !== item.currentVersionHash;
  const wasCleared = ["approved", "scheduled"].includes(item.status);
  return {
    ...item,
    currentVersionHash: newHash,
    status: changed && wasCleared ? "awaiting_approval" : item.status,
  };
}

/** Human content code, e.g. BER-2027-01-007. */
export function contentCode(brand: "ber" | "tre" | "tca", date: Date, seq: number): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${brand.toUpperCase()}-${y}-${m}-${String(seq).padStart(3, "0")}`;
}

export function utmUrl(base: string, campaign: string, code: string): string {
  const url = new URL(base);
  url.searchParams.set("utm_source", "linkedin");
  url.searchParams.set("utm_medium", "organic");
  url.searchParams.set("utm_campaign", campaign);
  url.searchParams.set("utm_content", code);
  return url.toString();
}
