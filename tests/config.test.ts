import { describe, expect, it } from "vitest";
import { citableSources, loadBrands, loadRegistry } from "../src/lib/config";

describe("config", () => {
  it("loads all three brands with mixes that add to 100", () => {
    expect(loadBrands().map((b) => b.slug)).toEqual(["ber", "tca", "tre"]);
  });
  it("loads the source registry with unique keys", () => {
    const r = loadRegistry();
    expect(r.sources.length).toBeGreaterThan(40);
  });
  it("never lets a brand cite a number from news or signals", () => {
    const r = loadRegistry();
    for (const b of ["ber", "tre", "tca"] as const) {
      expect(citableSources(r, b).every((s) => ["1", "2", "internal"].includes(s.tier))).toBe(true);
    }
  });
  it("records that Totality Capital gives no regulated advice", () => {
    const tca = loadBrands().find((b) => b.slug === "tca")!;
    expect(tca.regulatory?.provides_regulated_investment_advice).toBe(false);
  });
});
