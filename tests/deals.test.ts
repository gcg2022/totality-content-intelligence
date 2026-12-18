import { describe, expect, it } from "vitest";
import { buildReadout, readoutCardSvg, spotlightEligible, type Deal } from "../src/lib/integrations/deals/readout";

// FIXTURE DATA: invented for tests only, not real deals.
const deals: Deal[] = [
  { externalId: "t1", area: "Business Bay", propertyType: "apartment", askingAed: 1_720_000, originalAed: 2_020_000, dldVerified: true, trakheesiPermit: "TEST-1", status: "live" },
  { externalId: "t2", area: "JVC", propertyType: "apartment", askingAed: 800_000, originalAed: 1_000_000, dldVerified: true, status: "live" },
  { externalId: "t3", area: "Business Bay", propertyType: "apartment", askingAed: 900_000, originalAed: 1_000_000, dldVerified: true, status: "live" },
  { externalId: "t4", area: "Marina", propertyType: "apartment", askingAed: 500_000, originalAed: 1_000_000, dldVerified: false, status: "live" },
  { externalId: "t5", area: "JVC", propertyType: "villa", askingAed: 1, originalAed: 2, dldVerified: true, status: "sold" },
];

describe("deals readout", () => {
  const r = buildReadout(deals);
  it("uses only live, DLD-verified deals", () => {
    expect(r.liveCount).toBe(4);
    expect(r.usedCount).toBe(3);
  });
  it("computes median and range", () => {
    expect(r.minDiscountPct).toBe(10);
    expect(r.maxDiscountPct).toBe(20);
    expect(r.medianDiscountPct).toBe(14.9);
  });
  it("ranks areas", () => {
    expect(r.topAreas[0]).toEqual({ area: "Business Bay", count: 2 });
  });
  it("only spotlights deals with a permit", () => {
    expect(spotlightEligible(deals[0])).toBe(true);
    expect(spotlightEligible(deals[1])).toBe(false);
  });
  it("renders a card with the real numbers and no em dash", () => {
    const svg = readoutCardSvg(r, { weekLabel: "WEEK 1", source: "Totality Real Estate" });
    expect(svg).toContain(">3<");
    expect(svg).toContain("14.9%");
    expect(svg).not.toMatch(/\u2014/);
  });
});

import { parseCsv, toDeal } from "../src/lib/integrations/deals/source";
import { readoutContext, renderPng } from "../src/lib/workflows/deals";

describe("deals import and card", () => {
  it("parses a CSV export with quoted fields and numbers with commas", () => {
    const rows = parseCsv('external_id,area,property_type,asking_aed,original_aed,dld_verified,trakheesi_permit\nD1,"Business Bay, Dubai",apartment,"1,200,000","1,500,000",yes,\nD2,JVC,apartment,800000,,no,7101234\n');
    const deals = rows.map(toDeal);
    expect(deals[0]).toMatchObject({ externalId: "D1", area: "Business Bay, Dubai", askingAed: 1200000, originalAed: 1500000, dldVerified: true, trakheesiPermit: null, status: "live" });
    expect(deals[1]).toMatchObject({ originalAed: null, dldVerified: false, trakheesiPermit: "7101234" });
  });

  it("rejects a deal with no asking price", () => {
    expect(() => toDeal({ external_id: "x", area: "a", property_type: "villa", asking_aed: "" })).toThrow();
  });

  it("draws the card to PNG and hands the writer the same numbers", () => {
    const r = buildReadout([
      { externalId: "1", area: "Dubai Marina", propertyType: "apartment", askingAed: 900000, originalAed: 1000000, dldVerified: true, status: "live" },
      { externalId: "2", area: "JVC", propertyType: "apartment", askingAed: 700000, originalAed: 1000000, dldVerified: true, status: "live" },
    ]);
    const png = renderPng(readoutCardSvg(r, { weekLabel: "week of 21 Dec 2026", source: "test" }));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    const ctx = readoutContext(r, "week of 21 Dec 2026");
    expect(ctx).toContain('"median_discount_pct": 20');
    expect(ctx).toContain("totality_deals");
  });
});
