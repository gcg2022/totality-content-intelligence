import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import { loadBrands, loadWritingRules, type Brand } from "../config";

export type PromptName = "writer" | "editor" | "planner" | "research" | "reporter";

/**
 * Renders a system prompt from prompts/<name>.md. The output depends only on
 * versioned files, so it is stable between calls and the API can cache it.
 */
export function renderPrompt(name: PromptName, brand?: Brand, root = process.cwd()): string {
  const template = readFileSync(join(root, "prompts", `${name}.md`), "utf8");
  const vars: Record<string, string> = {
    brand_yaml: brand ? stringify(brand) : "",
    writing_rules: loadWritingRules(join(root, "config/writing-rules.md")),
    all_brands_yaml: stringify(loadBrands(join(root, "config/brands")).map((b) => ({ slug: b.slug, name: b.name, positioning: b.positioning, content_mix: b.content_mix }))),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (m, key: string) => {
    if (!(key in vars)) throw new Error(`Unknown prompt variable ${m} in prompts/${name}.md`);
    return vars[key];
  });
}

export function brandBySlug(slug: Brand["slug"]): Brand {
  const b = loadBrands().find((x) => x.slug === slug);
  if (!b) throw new Error(`Unknown brand ${slug}`);
  return b;
}
