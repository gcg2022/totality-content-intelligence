import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";

const ROOT = process.cwd();

const Fact = z.object({
  statement: z.string(),
  source: z.string(),
  verified: z.boolean(),
});

export const BrandSchema = z.object({
  slug: z.enum(["ber", "tre", "tca"]),
  name: z.string(),
  kind: z.enum(["personal", "company"]),
  account: z.enum(["linkedin_member", "linkedin_org"]),
  website: z.string().url().optional(),
  timezone: z.string(),
  positioning: z.string(),
  voice: z.object({
    register: z.string(),
    reference_lines: z.array(z.string()).optional(),
    do: z.array(z.string()),
    dont: z.array(z.string()),
  }),
  content_mix: z.record(z.string(), z.number()).refine(
    (mix) => Object.values(mix).reduce((a, b) => a + b, 0) === 100,
    "content_mix must add up to 100",
  ),
  cadence_start: z.object({
    posts_per_week: z.number().int().min(1).max(14),
    articles_per_month: z.number().int().min(0).max(8),
  }),
  conversion_goal: z.string(),
  facts: z.array(Fact).default([]),
  regulatory: z.record(z.string(), z.unknown()).optional(),
  special_streams: z.record(z.string(), z.unknown()).optional(),
  visual: z.record(z.string(), z.unknown()).optional(),
  lead_capture: z.array(z.string()).optional(),
  channels: z.record(z.string(), z.string()).optional(),
});
export type Brand = z.infer<typeof BrandSchema>;

export const SourceSchema = z.object({
  key: z.string().regex(/^[a-z0-9_]+$/),
  name: z.string(),
  tier: z.enum(["1", "2", "3", "4", "internal"]),
  url: z.string().url().optional(),
  feed: z.string().url().optional(),   // RSS/Atom; set only after the feed is checked
  access: z.enum(["api", "rss", "download", "website", "mcp", "manual", "internal"]),
  brands: z.array(z.enum(["ber", "tre", "tca"])).min(1),
  reliability: z.number().int().min(1).max(5),
  notes: z.string().optional(),
});
export type Source = z.infer<typeof SourceSchema>;

export const RegistrySchema = z.object({
  status: z.enum(["draft", "agreed"]),
  rules: z.object({
    max_age_days: z.record(z.string(), z.number().int().positive()),
    numbers_require_tier: z.array(z.string()),
    scraping_against_terms: z.literal("forbidden"),
    paid_sources_require_licence: z.literal(true),
  }),
  sources: z.array(SourceSchema).superRefine((sources, ctx) => {
    const seen = new Set<string>();
    for (const s of sources) {
      if (seen.has(s.key)) ctx.addIssue({ code: "custom", message: `duplicate source key ${s.key}` });
      seen.add(s.key);
    }
  }),
});
export type Registry = z.infer<typeof RegistrySchema>;

export function loadBrands(dir = join(ROOT, "config/brands")): Brand[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".yaml"))
    .sort()
    .map((f) => BrandSchema.parse(parse(readFileSync(join(dir, f), "utf8"))));
}

export function loadRegistry(file = join(ROOT, "config/sources.yaml")): Registry {
  return RegistrySchema.parse(parse(readFileSync(file, "utf8")));
}

export function loadWritingRules(file = join(ROOT, "config/writing-rules.md")): string {
  return readFileSync(file, "utf8");
}

/** Sources a brand may cite a number from. */
export function citableSources(registry: Registry, brand: Brand["slug"]): Source[] {
  return registry.sources.filter(
    (s) => s.brands.includes(brand) && registry.rules.numbers_require_tier.includes(s.tier),
  );
}
