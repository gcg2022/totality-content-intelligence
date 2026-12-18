import { describe, expect, it } from "vitest";
import { contentCode, contentHash, onNewVersion, transition, TransitionError, utmUrl } from "../src/lib/content/lifecycle";

describe("lifecycle", () => {
  const h1 = contentHash({ body: "v1" });
  const h2 = contentHash({ body: "v2" });

  it("refuses to schedule without approval of the current version", () => {
    expect(() => transition({ status: "approved", approvedVersionHash: h1, currentVersionHash: h2 }, "scheduled")).toThrow(TransitionError);
  });
  it("schedules when the approved hash matches", () => {
    expect(transition({ status: "approved", approvedVersionHash: h1, currentVersionHash: h1 }, "scheduled").status).toBe("scheduled");
  });
  it("sends a scheduled item back for approval when the text changes", () => {
    const s = onNewVersion({ status: "scheduled", approvedVersionHash: h1, currentVersionHash: h1 }, h2);
    expect(s.status).toBe("awaiting_approval");
  });
  it("hash ignores asset order and trailing whitespace", () => {
    expect(contentHash({ body: "x ", assetIds: ["b", "a"] })).toBe(contentHash({ body: "x", assetIds: ["a", "b"] }));
  });
  it("blocks illegal jumps", () => {
    expect(() => transition({ status: "idea", approvedVersionHash: null, currentVersionHash: null }, "published")).toThrow();
  });
  it("builds codes and UTM links", () => {
    expect(contentCode("ber", new Date("2027-01-05"), 7)).toBe("BER-2027-01-007");
    expect(utmUrl("https://totalityestates.com/distress-deals-dubai/", "distressed-deals", "BER-2027-01-007"))
      .toContain("utm_content=BER-2027-01-007");
  });
});
