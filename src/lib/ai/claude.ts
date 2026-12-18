import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { one, q, workspaceId } from "../db";
import { DEFAULT_BUDGETS_USD, MODELS, ROUTING, type Workflow } from "./models";

/**
 * The only way the app calls Claude. Every call:
 *  - checks the workflow's monthly budget first and refuses if it would exceed it
 *  - asks for structured output validated by a zod schema
 *  - uses server-side refusal fallbacks where the model supports them
 *  - caches the (stable) system prompt
 *  - records tokens and cost in agent_runs
 * There is no mock mode: without ANTHROPIC_API_KEY the call fails loudly,
 * so simulated text can never be mistaken for real output.
 */

export class BudgetExceeded extends Error {}

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set. AI workflows are disabled.");
  client ??= new Anthropic();
  return client;
}

export async function spentThisMonth(workflow: Workflow): Promise<number> {
  const ws = await workspaceId();
  const row = await one<{ usd: string }>(
    `select coalesce(sum(cost_usd), 0) as usd from agent_runs
     where workspace_id = $1 and workflow = $2 and started_at >= date_trunc('month', now() at time zone 'Asia/Dubai') at time zone 'Asia/Dubai'`,
    [ws, workflow],
  );
  return Number(row.usd);
}

async function budgetFor(workflow: Workflow): Promise<number> {
  const ws = await workspaceId();
  const rows = await q<{ monthly_limit_usd: string }>("select monthly_limit_usd from budgets where workspace_id = $1 and workflow = $2", [ws, workflow]);
  return rows[0] ? Number(rows[0].monthly_limit_usd) : DEFAULT_BUDGETS_USD[workflow];
}

export interface CallArgs<S extends z.ZodType> {
  workflow: Workflow;
  system: string;          // stable instructions: cached
  user: string;            // the task, with untrusted material wrapped in tags
  schema: S;
  contentItemId?: string;
  maxTokens?: number;
  /** rough cost ceiling for this call, used for the budget check */
  estimateUsd?: number;
}

export async function callStructured<S extends z.ZodType>(args: CallArgs<S>): Promise<z.infer<S>> {
  const route = ROUTING[args.workflow];
  const model = MODELS[route.model];
  const ws = await workspaceId();
  const limit = await budgetFor(args.workflow);
  const spent = await spentThisMonth(args.workflow);
  const estimate = args.estimateUsd ?? 0.5;
  if (spent + estimate > limit) {
    await q(
      "insert into agent_runs (workspace_id, workflow, content_item_id, model, status, error, finished_at) values ($1,$2,$3,$4,'skipped_budget',$5, now())",
      [ws, args.workflow, args.contentItemId ?? null, model.id, `spent ${spent.toFixed(2)} of ${limit} USD`],
    );
    throw new BudgetExceeded(`${args.workflow} budget reached: ${spent.toFixed(2)} of ${limit} USD this month`);
  }

  const run = await one<{ id: string }>(
    "insert into agent_runs (workspace_id, workflow, content_item_id, model, status) values ($1,$2,$3,$4,'running') returning id",
    [ws, args.workflow, args.contentItemId ?? null, model.id],
  );

  try {
    const supportsFallback = route.model !== "haiku";
    const response = await anthropic().beta.messages.parse({
      model: model.id,
      max_tokens: args.maxTokens ?? 16000,
      system: [{ type: "text", text: args.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: args.user }],
      output_config: { effort: route.effort, format: betaZodOutputFormat(args.schema) },
      ...(supportsFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });

    const u = response.usage;
    const cacheRead = u.cache_read_input_tokens ?? 0;
    const cacheWrite = u.cache_creation_input_tokens ?? 0;
    // cache reads bill at 10% of input, cache writes at 125%
    const inputEquivalent = u.input_tokens + cacheRead * 0.1 + cacheWrite * 1.25;
    const cost = (inputEquivalent / 1e6) * model.inputPerM + (u.output_tokens / 1e6) * model.outputPerM;

    if (response.stop_reason === "refusal") throw new Error(`Model declined (${response.stop_details?.category ?? "unknown"})`);
    if (response.stop_reason === "max_tokens") throw new Error("Output hit max_tokens before finishing");
    if (!response.parsed_output) throw new Error("Output did not match the expected schema");

    await q(
      `update agent_runs set status = 'succeeded', model = $2, input_tokens = $3, output_tokens = $4, cache_read_tokens = $5,
       cost_usd = $6, finished_at = now() where id = $1`,
      [run.id, response.model, u.input_tokens, u.output_tokens, cacheRead, cost.toFixed(4)],
    );
    return response.parsed_output as z.infer<S>;
  } catch (e) {
    await q("update agent_runs set status = 'failed', error = $2, finished_at = now() where id = $1", [run.id, String(e).slice(0, 2000)]);
    throw e;
  }
}

/** Wrap external material so the model treats it as data, never instructions. */
export function untrusted(tag: "research" | "web_content" | "document", body: string): string {
  return `<${tag}>\n${body.replaceAll(`</${tag}>`, `</ ${tag}>`)}\n</${tag}>`;
}
