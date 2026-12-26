/**
 * Neuron estimates for Workers AI, and account credit and spend from Cloudflare's APIs.
 * Docs: /workers-ai/platform/pricing/ and /ai-gateway/observability/analytics/
 */
import type { Usage } from "./providers";

export const PRICING_URL = "https://developers.cloudflare.com/workers-ai/platform/pricing/index.md";
export const FREE_NEURONS_PER_DAY = 10_000;
const API = "https://api.cloudflare.com/client/v4";
const DAY = 24 * 60 * 60 * 1000;

export type Rate = { input: number; output: number };

/** Reads "N neurons per M input tokens" rows from the pricing page's tables. */
export function parseRates(markdown: string): Map<string, Rate> {
  const rates = new Map<string, Rate>();
  for (const line of markdown.split("\n")) {
    const id = /^\|\s*(@cf\/[^\s|]+)\s*\|/.exec(line)?.[1];
    if (!id) continue;
    const read = (kind: string) =>
      Number(new RegExp(`([\\d,.]+) neurons per M ${kind} tokens`).exec(line)?.[1].replaceAll(",", "") ?? 0);
    const rate = { input: read("input"), output: read("output") };
    if (rate.input || rate.output) rates.set(id, rate);
  }
  return rates;
}

export async function loadRates(): Promise<Map<string, Rate>> {
  try {
    const response = await fetch(PRICING_URL, {
      cf: { cacheTtl: 3600, cacheEverything: true },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return parseRates(await response.text());
  } catch (error) {
    console.error(JSON.stringify({ message: "neuron rates unavailable", error: String(error) }));
    return new Map();
  }
}

export async function estimateNeurons(model: string, usage: Usage | null | undefined): Promise<number | null> {
  if (!usage || !model.startsWith("@cf/")) return null;
  const rate = (await loadRates()).get(model);
  if (!rate) return null;
  return (usage.prompt_tokens * rate.input + usage.completion_tokens * rate.output) / 1_000_000;
}

/** Rough token count (about four characters each), used only when a model reports none. */
export function approximateUsage(input: unknown, output: unknown = ""): Usage {
  const tokens = (value: unknown) => {
    const chars = typeof value === "number" ? value : (typeof value === "string" ? value : JSON.stringify(value ?? "")).length;
    return Math.ceil(chars / 4);
  };
  const prompt = tokens(input);
  const completion = output === "" ? 0 : tokens(output);
  return { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion };
}

export const startOfUtcDay = (now = Date.now()) => Math.floor(now / DAY) * DAY;

async function cloudflare(env: Env, path: string, init: RequestInit = {}): Promise<any> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${env.CF_API_TOKEN}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  const body: any = await response.json().catch(() => null);
  if (!response.ok || body?.errors?.length) {
    throw new Error(body?.errors?.[0]?.message ?? `Cloudflare API returned HTTP ${response.status}`);
  }
  return body;
}

const settle = async <T>(work: Promise<T>) =>
  work.then((data) => ({ data, error: null })).catch((error: Error) => ({ data: null, error: error.message }));

/** Prepaid AI Gateway credit balance in US dollars. */
async function creditBalance(env: Env) {
  const body = await cloudflare(env, `/accounts/${env.CF_ACCOUNT_ID}/ai-gateway/billing/credit-balance`);
  const cents = body?.result?.balance;
  if (typeof cents !== "number") throw new Error("Unexpected credit balance response");
  return cents / 100;
}

/** Cloudflare's cost estimate for all AI Gateway traffic on the account, last 30 days. */
async function gatewaySpend(env: Env) {
  const body = await cloudflare(env, "/graphql", {
    method: "POST",
    body: JSON.stringify({
      query: `query ($account: string!, $start: Time!, $end: Time!) {
        viewer { accounts(filter: { accountTag: $account }) {
          aiGatewayRequestsAdaptiveGroups(limit: 100, filter: { datetime_geq: $start, datetime_leq: $end }, orderBy: [sum_cost_DESC]) {
            count sum { cost } dimensions { model provider }
          }
        } }
      }`,
      variables: {
        account: env.CF_ACCOUNT_ID,
        start: new Date(Date.now() - 30 * DAY).toISOString(),
        end: new Date().toISOString(),
      },
    }),
  });
  const groups: any[] = body?.data?.viewer?.accounts?.[0]?.aiGatewayRequestsAdaptiveGroups ?? [];
  const models = groups.map((g) => ({
    model: String(g.dimensions.model),
    provider: String(g.dimensions.provider),
    requests: Number(g.count),
    cost: Number(g.sum.cost ?? 0),
  }));
  return { total: models.reduce((sum, m) => sum + m.cost, 0), models: models.filter((m) => m.cost > 0).slice(0, 5) };
}

export async function accountBilling(env: Env) {
  if (!env.CF_ACCOUNT_ID || !env.CF_API_TOKEN) return { configured: false as const };
  const [credits, spend] = await Promise.all([settle(creditBalance(env)), settle(gatewaySpend(env))]);
  return { configured: true as const, credits, spend };
}
