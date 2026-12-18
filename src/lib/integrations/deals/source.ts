import { readFileSync } from "node:fs";
import { z } from "zod";
import type { Deal } from "./readout";

/**
 * Where distressed deals come from. The public page hides prices behind
 * sign-up, so the real adapter reads the website backend (location still to be
 * confirmed by Ber). Until then deals arrive as a JSON or CSV export.
 */
export interface DealSource {
  name: string;
  fetch(): Promise<Deal[]>;
}

const num = z.preprocess((v) => (v === "" || v == null ? null : Number(String(v).replace(/[, ]/g, ""))), z.number().nullable());
const bool = z.preprocess((v) => (typeof v === "string" ? ["true", "yes", "1", "y"].includes(v.toLowerCase()) : !!v), z.boolean());

export const DealRecord = z.object({
  external_id: z.string().min(1),
  area: z.string().min(1),
  project: z.string().nullish(),
  property_type: z.string().min(1),
  bedrooms: num.optional(),
  size_sqft: num.optional(),
  asking_aed: num.pipe(z.number().positive()),
  original_aed: num.optional(),
  dld_verified: bool.optional().default(false),
  trakheesi_permit: z.string().nullish().transform((v) => (v ? v.trim() : null)),
  status: z.enum(["live", "sold", "withdrawn"]).optional().default("live"),
  listed_at: z.string().nullish(),
});

export function toDeal(raw: unknown): Deal & { project?: string | null } {
  const r = DealRecord.parse(raw);
  return {
    externalId: r.external_id, area: r.area.trim(), project: r.project ?? null, propertyType: r.property_type,
    bedrooms: r.bedrooms ?? null, sizeSqft: r.size_sqft ?? null, askingAed: r.asking_aed!, originalAed: r.original_aed ?? null,
    dldVerified: r.dld_verified, trakheesiPermit: r.trakheesi_permit, status: r.status, listedAt: r.listed_at ?? null,
  };
}

/** Minimal CSV: header row, comma separated, double quotes for fields with commas. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  const [header, ...body] = rows;
  if (!header) return [];
  const keys = header.map((h) => h.trim().toLowerCase());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

export class FileDealSource implements DealSource {
  constructor(private path: string) {}
  get name() { return `file:${this.path}`; }
  async fetch(): Promise<Deal[]> {
    const text = readFileSync(this.path, "utf8");
    const records = this.path.endsWith(".csv") ? parseCsv(text) : (JSON.parse(text) as unknown[]);
    return records.map(toDeal);
  }
}
