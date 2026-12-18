import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";
import { parseExport, parseGrid, toDay, toNumber } from "../src/lib/integrations/linkedin/exports";
import { dataCardSvg, uncitedValues } from "../src/lib/creative/cards";
import { renderPng } from "../src/lib/creative/render";
import { numbersIn, reportPeriod, unsupportedNumbers } from "../src/lib/workflows/reports";
import { notify } from "../src/lib/integrations/telegram";
import { CONTENT_CODE } from "../src/lib/workflows/leads";

// FIXTURE DATA: invented rows shaped like LinkedIn exports, not real analytics.
describe("LinkedIn export parsing", () => {
  it("reads numbers and dates the way LinkedIn writes them", () => {
    expect(toNumber("1,234")).toBe(1234);
    expect(toNumber("4.5%")).toBeNull();
    expect(toNumber("")).toBeNull();
    expect(toDay("12/3/2026")).toBe("2026-12-03");
    expect(toDay("2026-12-03T00:00:00Z")).toBe("2026-12-03");
    expect(toDay("yesterday")).toBeNull();
  });

  it("finds the header under title rows and merges side-by-side tables by URL", () => {
    const r = parseGrid({ name: "TOP POSTS", rows: [
      ["Maximum of 50 posts available", "", "", "", "", ""],
      [],
      ["Post URL", "Post publish date", "Engagements", "Post URL", "Post publish date", "Impressions"],
      ["https://www.linkedin.com/feed/update/urn:li:activity:1", "12/1/2026", "40", "https://www.linkedin.com/feed/update/urn:li:activity:2", "12/2/2026", "5,100"],
      ["https://www.linkedin.com/feed/update/urn:li:activity:2", "12/2/2026", "88", "https://www.linkedin.com/feed/update/urn:li:activity:1", "12/1/2026", "2,000"],
    ] });
    expect(r.sheet.kind).toBe("posts");
    expect(r.sheet.ignored).toContain("engagements");
    const byUrl = Object.fromEntries(r.posts.map((p) => [p.postUrl.slice(-1), p]));
    expect(byUrl["1"]).toMatchObject({ postedAt: "2026-12-01", impressions: 2000 });
    expect(byUrl["2"]).toMatchObject({ postedAt: "2026-12-02", impressions: 5100 });
    expect(byUrl["1"].reactions).toBeNull(); // not in the export, so not invented
  });

  it("reads daily follower rows and ignores sheets it does not know", () => {
    const daily = parseGrid({ name: "FOLLOWERS", rows: [["Total followers on 12/18/2026:", "1,200"], [], ["Date", "New followers"], ["12/17/2026", "3"]] });
    expect(daily.sheet.kind).toBe("daily");
    expect(daily.daily).toEqual([{ day: "2026-12-17", impressions: null, membersReached: null, newFollowers: 3, totalFollowers: null }]);
    expect(parseGrid({ name: "DEMOGRAPHICS", rows: [["Top Demographics", "Value", "Percentage"], ["Job titles", "Founder", "5%"]] }).sheet.kind).toBe("ignored");
  });

  it("reads an .xlsx file", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("ENGAGEMENT");
    ws.addRow(["Date", "Impressions", "Engagements"]);
    ws.addRow([new Date(Date.UTC(2026, 11, 17)), 1500, 30]);
    const bytes = Buffer.from(await wb.xlsx.writeBuffer());
    const out = await parseExport("export.xlsx", bytes);
    expect(out.daily).toEqual([{ day: "2026-12-17", impressions: 1500, membersReached: null, newFollowers: null, totalFollowers: null }]);
    await expect(parseExport("export.pdf", bytes)).rejects.toThrow(/xlsx/);
  });
});

describe("data cards", () => {
  it("only draws values the post cites", () => {
    expect(uncitedValues([{ label: "a", value: "12%" }, { label: "b", value: "AED 1.2m" }], ["12 %", "AED 1.2m"])).toEqual([]);
    expect(uncitedValues([{ label: "a", value: "15%" }], ["12%"])).toEqual(["15%"]);
  });

  it("renders bars and stat cards to PNG and escapes text", () => {
    const bars = dataCardSvg({ title: "Prices by area <test>", brand: "tre", source: "dld_open_data", items: [{ label: "Marina", value: "12%" }, { label: "JVC", value: "8%" }] });
    expect(bars).toContain("<rect x=\"440\"");
    expect(bars).toContain("&lt;test&gt;");
    const stats = dataCardSvg({ title: "x", brand: "tca", source: "imf", items: [{ label: "GDP growth", value: "4%" }, { label: "Inflation", value: "AED 2bn" }] });
    expect(stats).not.toContain("<rect x=\"440\"");
    expect(renderPng(bars).subarray(1, 4).toString()).toBe("PNG");
  });
});

describe("reports", () => {
  it("picks last week (Mon to Mon) and last month in Dubai time", () => {
    // Sunday 21 Dec 2026, 08:30 Dubai
    expect(reportPeriod("weekly", new Date("2026-12-21T04:30:00Z"))).toEqual({ start: "2026-12-14", end: "2026-12-21" });
    expect(reportPeriod("monthly", new Date("2027-01-01T06:00:00Z"))).toEqual({ start: "2026-12-01", end: "2027-01-01" });
  });

  it("rejects narrative numbers that are not in the data", () => {
    const data = { posts: 4, median: 1250, rate: 3.5, period: "2026-12-14" };
    expect([...numbersIn("1,250 and 3.50")]).toEqual(["1250", "3.5"]);
    expect(unsupportedNumbers("4 posts, median 1,250, rate 3.5%, week of 2026-12-14", data)).toEqual([]);
    expect(unsupportedNumbers("Up 20% on 4 posts", data)).toEqual(["20"]);
  });
});

describe("telegram and leads", () => {
  it("stays off without a token and posts to the one chat when set", async () => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "");
    expect(await notify("x")).toBe("disabled");
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "t");
    vi.stubEnv("TELEGRAM_CHAT_ID", "42");
    const f = vi.fn(async () => new Response("{}", { status: 200 }));
    expect(await notify("hello", f as unknown as typeof fetch)).toBe("sent");
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, { body: string }])[1].body)).toMatchObject({ chat_id: "42", text: "hello" });
    vi.unstubAllEnvs();
  });

  it("recognises content codes for attribution", () => {
    expect(CONTENT_CODE.test("BER-2027-01-004")).toBe(true);
    expect(CONTENT_CODE.test("ber-2027-01-004")).toBe(false);
    expect(CONTENT_CODE.test("XYZ-2027-01-004")).toBe(false);
  });
});
