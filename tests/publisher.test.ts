import { describe, expect, it } from "vitest";
import { SimulatedPublisher, validate } from "../src/lib/integrations/linkedin/publisher";

describe("simulated publisher", () => {
  it("refuses articles, which LinkedIn's API cannot publish", () => {
    expect(validate({ idempotencyKey: "k", accountUrn: "u", format: "article", commentary: "x" })).toHaveLength(1);
  });
  it("never publishes the same item twice", async () => {
    const p = new SimulatedPublisher();
    const req = { idempotencyKey: "BER-1:abc", accountUrn: "urn:li:person:test", format: "text" as const, commentary: "hello" };
    const a = await p.publish(req);
    const b = await p.publish(req);
    expect(a).toBe(b);
    expect(a.method).toBe("simulated");
  });
});
