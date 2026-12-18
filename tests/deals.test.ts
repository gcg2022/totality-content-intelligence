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
