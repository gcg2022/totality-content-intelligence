import { describe, expect, it } from "vitest";
import { extractFigures, isBlocked, lint } from "../src/lib/editor/lint";

const ok = "Business Bay resales cleared at AED 1,694 per sqft last month. I would still wait for Q1.";

describe("lint", () => {
  it("passes a clean, cited post", () => {
    const f = lint({ body: ok, brand: "tre", citedFigures: extractFigures(ok) });
    expect(isBlocked(f)).toBe(false);
  });
  it("blocks em dashes", () => {
    const f = lint({ body: "Prices fell \u2014 again.", brand: "ber" });
    expect(f.find((x) => x.check === "em_dash")?.severity).toBe("blocking");
  });
  it("blocks uncited figures", () => {
    const f = lint({ body: "Yields hit 8% in Dubai South.", brand: "tre" });
    expect(f.find((x) => x.check === "uncited_figures")).toBeTruthy();
  });
  it("blocks guaranteed returns", () => {
    expect(isBlocked(lint({ body: "A guaranteed return on day one.", brand: "tre" }))).toBe(true);
  });
  it("blocks offer language on Totality Capital only", () => {
    const body = "We are accepting investment mandates this quarter.";
    expect(isBlocked(lint({ body, brand: "tca" }))).toBe(true);
    expect(lint({ body, brand: "ber" }).some((x) => x.check === "tca_offer_language")).toBe(false);
  });
  it("blocks a property promotion with no Trakheesi permit", () => {
    const f = lint({ body: "Two-bed in Business Bay.", brand: "ber", promotesSpecificProperty: true });
    expect(f.find((x) => x.check === "trakheesi_permit")?.severity).toBe("blocking");
  });
  it("blocks too many hashtags and emoji", () => {
    expect(isBlocked(lint({ body: "Hi #a #b #c #d", brand: "ber" }))).toBe(true);
    expect(isBlocked(lint({ body: "Hi \u{1F680}\u{1F525}", brand: "ber" }))).toBe(true);
  });
  it("blocks a cluster of AI tells", () => {
    const body = "Moreover, Dubai boasts a vibrant market. Furthermore it is a game-changer.";
    expect(lint({ body, brand: "ber" }).find((x) => x.check === "ai_tells")?.severity).toBe("blocking");
  });
  it("blocks open [Ber: ...] placeholders", () => {
    expect(isBlocked(lint({ body: "I bought my first unit in [Ber: which year?].", brand: "ber" }))).toBe(true);
  });
});
