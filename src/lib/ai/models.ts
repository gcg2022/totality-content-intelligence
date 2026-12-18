/**
 * Model routing. Expensive models only where they earn it.
 * Prices: Claude API list prices per million tokens, checked 2026-12-17.
 * Re-check before changing budgets (docs/COST_ANALYSIS.md).
 */

export type Workflow =
  | "research_scan"     // classify and tag many items
  | "planner"           // monthly and weekly calendars
  | "writer"            // drafts for company pages
  | "writer_ber"        // Ber's voice and all articles
  | "editor"            // fact check and compliance
  | "reporter";         // weekly and monthly reports

export const MODELS = {
  opus: { id: "claude-opus-5-5", inputPerM: 4.0, outputPerM: 20.0 },
  sonnet: { id: "claude-sonnet-5-5", inputPerM: 2.0, outputPerM: 10.0 },
  haiku: { id: "claude-haiku-5-5", inputPerM: 0.1, outputPerM: 0.5 },
} as const;

export const ROUTING: Record<Workflow, { model: keyof typeof MODELS; effort: "low" | "medium" | "high" }> = {
  research_scan: { model: "haiku", effort: "low" },
  planner: { model: "opus", effort: "high" },
  writer: { model: "sonnet", effort: "medium" },
  writer_ber: { model: "opus", effort: "high" },
  editor: { model: "opus", effort: "high" },
  reporter: { model: "sonnet", effort: "medium" },
};

/** Default monthly budget per workflow in USD (60 items a month, with buffer). */
export const DEFAULT_BUDGETS_USD: Record<Workflow, number> = {
  research_scan: 10,
  planner: 8,
  writer: 12,
  writer_ber: 20,
  editor: 15,
  reporter: 5,
};

export function costUsd(model: keyof typeof MODELS, inputTokens: number, outputTokens: number, batch = false): number {
  const m = MODELS[model];
  const raw = (inputTokens / 1e6) * m.inputPerM + (outputTokens / 1e6) * m.outputPerM;
  return batch ? raw * 0.5 : raw;
}

export function withinBudget(spentThisMonthUsd: number, nextCallEstimateUsd: number, limitUsd: number): boolean {
  return spentThisMonthUsd + nextCallEstimateUsd <= limitUsd;
}
