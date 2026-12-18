/**
 * Distressed deals: weekly readout statistics and the image card.
 * Numbers on the card are drawn by code from the data, never by an image model.
 */

export interface Deal {
  externalId: string;
  area: string;
  propertyType: string;
  bedrooms?: number | null;
  sizeSqft?: number | null;
  askingAed: number;
  originalAed?: number | null;
  dldVerified: boolean;
  trakheesiPermit?: string | null;
  status: "live" | "sold" | "withdrawn";
  listedAt?: string | null; // ISO date
}

export interface Readout {
  liveCount: number;
  usedCount: number; // live, verified, with an original price
  medianDiscountPct: number | null;
  minDiscountPct: number | null;
  maxDiscountPct: number | null;
  topAreas: { area: string; count: number }[];
  standout: (Deal & { discountPct: number }) | null;
}

export function discountPct(d: Deal): number | null {
  if (!d.originalAed || d.originalAed <= 0) return null;
  return Math.round(((d.originalAed - d.askingAed) / d.originalAed) * 1000) / 10;
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round(((s[mid - 1] + s[mid]) / 2) * 10) / 10;
}

export function buildReadout(deals: Deal[]): Readout {
  const live = deals.filter((d) => d.status === "live");
  const usable = live
    .filter((d) => d.dldVerified)
    .map((d) => ({ ...d, discountPct: discountPct(d) }))
    .filter((d): d is Deal & { discountPct: number } => d.discountPct !== null);

  const discounts = usable.map((d) => d.discountPct);
  const areaCounts = new Map<string, number>();
  for (const d of usable) areaCounts.set(d.area, (areaCounts.get(d.area) ?? 0) + 1);
  const topAreas = [...areaCounts.entries()]
    .map(([area, count]) => ({ area, count }))
    .sort((a, b) => b.count - a.count || a.area.localeCompare(b.area))
    .slice(0, 3);

  const standout = usable.length ? [...usable].sort((a, b) => b.discountPct - a.discountPct)[0] : null;

  return {
    liveCount: live.length,
    usedCount: usable.length,
    medianDiscountPct: median(discounts),
    minDiscountPct: discounts.length ? Math.min(...discounts) : null,
    maxDiscountPct: discounts.length ? Math.max(...discounts) : null,
    topAreas,
    standout,
  };
}

/** Spotlights need a verified deal with a Trakheesi permit. */
export function spotlightEligible(d: Deal): boolean {
  return d.status === "live" && d.dldVerified && !!d.trakheesiPermit && discountPct(d) !== null;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** 1200x1200 LinkedIn feed card, SVG. Rendered to PNG by the creative workflow. */
export function readoutCardSvg(r: Readout, opts: { weekLabel: string; source: string }): string {
  const pct = (x: number | null) => (x === null ? "n/a" : `${x}%`);
  const areas = r.topAreas.map((a) => `${esc(a.area)} (${a.count})`).join("  ·  ") || "n/a";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200">
  <rect width="1200" height="1200" fill="#0E1A24"/>
  <text x="80" y="140" fill="#C9A96E" font-family="Inter, Arial, sans-serif" font-size="34" letter-spacing="4">DUBAI DISTRESSED DEALS · ${esc(opts.weekLabel)}</text>
  <text x="80" y="420" fill="#FFFFFF" font-family="Inter, Arial, sans-serif" font-size="260" font-weight="700">${r.usedCount}</text>
  <text x="80" y="490" fill="#B8C2CC" font-family="Inter, Arial, sans-serif" font-size="40">verified deals at least 10% below original price</text>
  <text x="80" y="680" fill="#FFFFFF" font-family="Inter, Arial, sans-serif" font-size="120" font-weight="700">${pct(r.medianDiscountPct)}</text>
  <text x="80" y="740" fill="#B8C2CC" font-family="Inter, Arial, sans-serif" font-size="40">median discount (range ${pct(r.minDiscountPct)} to ${pct(r.maxDiscountPct)})</text>
  <text x="80" y="880" fill="#B8C2CC" font-family="Inter, Arial, sans-serif" font-size="36">Most deals: ${areas}</text>
  <text x="80" y="1110" fill="#6F7D8A" font-family="Inter, Arial, sans-serif" font-size="26">Source: ${esc(opts.source)}. Prices checked against DLD comparables.</text>
</svg>`;
}
