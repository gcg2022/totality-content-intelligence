import ExcelJS from "exceljs";
import { parseCsv } from "../deals/source";

/**
 * Reads LinkedIn analytics exports (the .xlsx from a profile or page's
 * analytics, or a sheet saved as .csv). LinkedIn changes these files often, so
 * columns are found by name, not position, and the importer reports which
 * columns it used and which it ignored. Nothing is estimated or filled in: a
 * number missing from the export stays empty.
 */

export interface PostRow {
  postUrl: string;
  postedAt: string | null;   // YYYY-MM-DD
  text: string | null;
  impressions: number | null;
  membersReached: number | null;
  reactions: number | null;
  comments: number | null;
  reposts: number | null;
  clicks: number | null;
  follows: number | null;
}

export interface DailyRow {
  day: string;               // YYYY-MM-DD
  impressions: number | null;
  membersReached: number | null;
  newFollowers: number | null;
  totalFollowers: number | null;
}

export interface ParsedExport {
  posts: PostRow[];
  daily: DailyRow[];
  sheets: { name: string; kind: "posts" | "daily" | "ignored"; used: string[]; ignored: string[] }[];
}

type Grid = { name: string; rows: string[][] };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const POST_COLS = {
  postUrl: ["post url", "post link", "update link", "url", "link"],
  postedAt: ["post publish date", "post date", "created date", "date posted", "published date", "publish date"],
  text: ["post title", "post text", "update title", "post content", "post"],
  impressions: ["impressions"],
  membersReached: ["members reached", "unique impressions", "reach"],
  reactions: ["reactions", "likes"],
  comments: ["comments"],
  reposts: ["reposts", "shares"],
  clicks: ["clicks"],
  follows: ["follows", "follows from post"],
} as const;

const DAILY_COLS = {
  day: ["date", "day"],
  impressions: ["impressions", "total impressions"],
  membersReached: ["members reached", "unique impressions"],
  newFollowers: ["new followers", "total followers gained", "followers gained"],
  totalFollowers: ["total followers"],
} as const;

const KNOWN = new Set([...Object.values(POST_COLS).flat(), ...Object.values(DAILY_COLS).flat(), "engagements", "engagement rate", "ctr"]);

export function toNumber(v: string | undefined): number | null {
  if (v == null) return null;
  const s = v.replace(/[,\s]/g, "");
  if (s === "" || s === "-" || /%$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** ISO dates as they are; slash dates as LinkedIn writes them, month first. */
export function toDay(v: string | undefined): string | null {
  if (!v) return null;
  const s = v.trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  return null;
}

function findCol(header: string[], aliases: readonly string[], from = 0, to = header.length): number {
  for (const a of aliases) {
    const i = header.findIndex((h, n) => n >= from && n < to && h === a);
    if (i >= 0) return i;
  }
  return -1;
}

/** The header is the first row that names a column we know. Exports put titles above it. */
function headerIndex(rows: string[][]): number {
  return rows.findIndex((r) => r.filter((c) => KNOWN.has(norm(c))).length >= 2);
}

export function parseGrid(grid: Grid): { posts: PostRow[]; daily: DailyRow[]; sheet: ParsedExport["sheets"][number] } {
  const hi = headerIndex(grid.rows);
  if (hi < 0) return { posts: [], daily: [], sheet: { name: grid.name, kind: "ignored", used: [], ignored: [] } };
  const header = grid.rows[hi].map(norm);
  const body = grid.rows.slice(hi + 1).filter((r) => r.some((c) => c.trim() !== ""));
  const used = new Set<number>();

  const urlCols = header.map((h, i) => ((POST_COLS.postUrl as readonly string[]).includes(h) ? i : -1)).filter((i) => i >= 0);
  if (urlCols.length) {
    // Some sheets hold two tables side by side (top posts by engagement and by
    // impressions). Each URL column starts a block; rows merge by URL.
    const byUrl = new Map<string, PostRow>();
    urlCols.forEach((start, b) => {
      const end = urlCols[b + 1] ?? header.length;
      const col = Object.fromEntries(Object.entries(POST_COLS).map(([k, al]) => [k, findCol(header, al, start, end)])) as Record<keyof typeof POST_COLS, number>;
      Object.values(col).forEach((i) => i >= 0 && used.add(i));
      for (const r of body) {
        const url = r[col.postUrl]?.trim();
        if (!url || !/^https?:\/\//.test(url)) continue;
        const prev = byUrl.get(url);
        const get = (k: keyof typeof POST_COLS) => (col[k] >= 0 ? r[col[k]] : undefined);
        const row: PostRow = {
          postUrl: url,
          postedAt: toDay(get("postedAt")) ?? prev?.postedAt ?? null,
          text: get("text")?.trim().slice(0, 500) || prev?.text || null,
          impressions: toNumber(get("impressions")) ?? prev?.impressions ?? null,
          membersReached: toNumber(get("membersReached")) ?? prev?.membersReached ?? null,
          reactions: toNumber(get("reactions")) ?? prev?.reactions ?? null,
          comments: toNumber(get("comments")) ?? prev?.comments ?? null,
          reposts: toNumber(get("reposts")) ?? prev?.reposts ?? null,
          clicks: toNumber(get("clicks")) ?? prev?.clicks ?? null,
          follows: toNumber(get("follows")) ?? prev?.follows ?? null,
        };
        byUrl.set(url, row);
      }
    });
    return { posts: [...byUrl.values()], daily: [], sheet: sheetInfo(grid.name, "posts", header, used) };
  }

  const col = Object.fromEntries(Object.entries(DAILY_COLS).map(([k, al]) => [k, findCol(header, al)])) as Record<keyof typeof DAILY_COLS, number>;
  if (col.day < 0) return { posts: [], daily: [], sheet: sheetInfo(grid.name, "ignored", header, used) };
  Object.values(col).forEach((i) => i >= 0 && used.add(i));
  const daily: DailyRow[] = [];
  for (const r of body) {
    const day = toDay(r[col.day]);
    if (!day) continue;
    const get = (k: keyof typeof DAILY_COLS) => (col[k] >= 0 ? toNumber(r[col[k]]) : null);
    daily.push({ day, impressions: get("impressions"), membersReached: get("membersReached"), newFollowers: get("newFollowers"), totalFollowers: get("totalFollowers") });
  }
  return { posts: [], daily, sheet: sheetInfo(grid.name, "daily", header, used) };
}

function sheetInfo(name: string, kind: "posts" | "daily" | "ignored", header: string[], used: Set<number>) {
  return {
    name, kind,
    used: [...new Set(header.filter((h, i) => used.has(i) && h))],
    ignored: [...new Set(header.filter((h, i) => !used.has(i) && h))],
  };
}

function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("hyperlink" in v && typeof v.hyperlink === "string") return v.hyperlink;
    if ("text" in v && typeof v.text === "string") return v.text;
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
    return "";
  }
  return String(v);
}

export async function readGrids(name: string, bytes: Buffer): Promise<Grid[]> {
  if (/\.csv$/i.test(name)) {
    const rows = parseCsv(bytes.toString("utf8"));
    if (!rows.length) return [];
    const header = Object.keys(rows[0]);
    return [{ name, rows: [header, ...rows.map((r) => header.map((h) => r[h] ?? ""))] }];
  }
  if (!/\.xlsx$/i.test(name)) throw new Error("Upload the .xlsx export from LinkedIn, or a sheet saved as .csv");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  return wb.worksheets.map((ws) => {
    const rows: string[][] = [];
    ws.eachRow({ includeEmpty: true }, (row) => {
      const cells: string[] = [];
      for (let c = 1; c <= ws.columnCount; c++) cells.push(cellText(row.getCell(c).value));
      rows.push(cells);
    });
    return { name: ws.name, rows };
  });
}

export async function parseExport(name: string, bytes: Buffer): Promise<ParsedExport> {
  const out: ParsedExport = { posts: [], daily: [], sheets: [] };
  for (const g of await readGrids(name, bytes)) {
    const r = parseGrid(g);
    out.posts.push(...r.posts);
    out.daily.push(...r.daily);
    out.sheets.push(r.sheet);
  }
  return out;
}
