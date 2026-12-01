// The monthly AI spend cap. Every paid model call, through llm.ts or the older
// helpers in wp8.ts, asks assertUnderAiCap() before it runs and writes one
// ai_runs row after. A company whose ai_runs for the month (New York time)
// add up to its cap gets AiCapError instead of a model call. The cap is $10
// unless company_ai_caps holds another figure for the company (migration 207).
//
// Calls that belong to no company (the signed out chats, global jobs) are
// logged with a null company and are not capped.
import { AsyncLocalStorage } from 'node:async_hooks';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const AI_CAP_MESSAGE = 'Monthly AI limit reached';

/** The company is at its cap for the month. Not retryable until the month turns or the cap is raised. */
export class AiCapError extends Error {
  readonly code = 'ai_cap';
  readonly retryable = false;
  readonly status = 402;
  constructor() {
    super(AI_CAP_MESSAGE);
    this.name = 'AiCapError';
  }
}

export function isAiCapError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'ai_cap';
}

// ---------------------------------------------------------------- whose call

const scope = new AsyncLocalStorage<{ companyId: string | null }>();

/**
 * Names the company every model call in the rest of this request is for.
 * A handler calls it once, right after it knows the caller's company; a call
 * that passes its own companyId still wins.
 */
export function aiCompany(companyId: string | null | undefined): void {
  scope.enterWith({ companyId: companyId ?? null });
}

/** The same for one stretch of work: a job that walks several companies wraps each one. */
export function withAiCompany<T>(companyId: string | null | undefined, fn: () => T): T {
  return scope.run({ companyId: companyId ?? null }, fn);
}

export function aiCompanyFor(explicit?: string | null): string | null {
  return explicit ?? scope.getStore()?.companyId ?? null;
}

// ---------------------------------------------------------------- prices

export type TokenCounts = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
};

type Price = { input: number; output: number; cacheRead: number };
// USD per million tokens. Cache writes (5 minute TTL) are 1.25x input. Matched
// by prefix, first hit wins, so a longer id sits above the one it starts with.
const PRICES: Array<{ prefix: string; price: Price; long?: { over: number; price: Price } }> = [
  { prefix: 'claude-opus-5-5', price: { input: 4, output: 20, cacheRead: 0.2 } },
  { prefix: 'claude-opus-', price: { input: 5, output: 25, cacheRead: 0.5 } },
  { prefix: 'claude-sonnet-5-5', price: { input: 2, output: 10, cacheRead: 0.1 } },
  { prefix: 'claude-sonnet-5', price: { input: 2, output: 10, cacheRead: 0.2 } },
  { prefix: 'claude-sonnet-4', price: { input: 3, output: 15, cacheRead: 0.3 } },
  {
    prefix: 'claude-haiku-5-5',
    price: { input: 0.1, output: 0.5, cacheRead: 0.01 },
    // Haiku 5.5 bills a second rate card when the prompt is over 100K tokens.
    long: { over: 100_000, price: { input: 0.5, output: 2.5, cacheRead: 0.05 } },
  },
  { prefix: 'claude-haiku-4-5', price: { input: 1, output: 5, cacheRead: 0.1 } },
  { prefix: 'claude-fable-5-2', price: { input: 8, output: 40, cacheRead: 0.2 } },
  { prefix: 'claude-fable-', price: { input: 10, output: 50, cacheRead: 1 } },
  { prefix: 'gpt-4o-mini', price: { input: 0.15, output: 0.6, cacheRead: 0.075 } },
];
// A model missing from the table is billed at the dearest rate in it, so a
// model swapped in through an env var can never run free of the cap.
const CEILING: Price = { input: 10, output: 50, cacheRead: 1 };
const CACHE_WRITE_MULTIPLIER = 1.25;
/** Anthropic's server side web search: $10 per 1,000 searches. */
export const WEB_SEARCH_USD = 0.01;

function priced(p: Price, t: TokenCounts): number {
  return (
    (t.inputTokens * p.input +
      t.cacheWriteTokens * p.input * CACHE_WRITE_MULTIPLIER +
      t.cacheReadTokens * p.cacheRead +
      t.outputTokens * p.output) /
    1_000_000
  );
}

/** Token cost of one call; null when the model is not in the price table. */
export function estimateCostUsd(model: string, t: TokenCounts): number | null {
  const entry = PRICES.find((p) => model.startsWith(p.prefix));
  if (!entry) return null;
  const prompt = t.inputTokens + t.cacheReadTokens + t.cacheWriteTokens;
  return priced(entry.long && prompt > entry.long.over ? entry.long.price : entry.price, t);
}

/** What a call counts for against the cap: tokens (an unknown model at the ceiling rate) plus web searches. */
export function chargeUsd(model: string, t: TokenCounts, webSearches = 0): number {
  return (estimateCostUsd(model, t) ?? priced(CEILING, t)) + webSearches * WEB_SEARCH_USD;
}

// ---------------------------------------------------------------- the cap

type Db = Pick<SupabaseClient, 'from' | 'rpc'>;
export type SpendDeps = { supabase?: Db | null; now?: () => number };

let defaultDb: Db | null | undefined;
function dbFrom(deps: SpendDeps): Db | null {
  if (deps.supabase !== undefined) return deps.supabase;
  if (defaultDb === undefined) {
    const url = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    defaultDb = url && key ? createClient(url, key) : null;
    if (!defaultDb) console.warn('ai spend: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set, the AI cap is off');
  }
  return defaultDb;
}

// What this worker last read for a company, plus what it has spent since.
// Read again after FRESH_MS, so a cap raised in ops lifts within that time and
// spend from other workers is picked up. A burst of parallel calls can overrun
// the cap by what is in flight; nothing more starts once the total is over.
type Standing = { spent: number; cap: number; at: number; loading?: Promise<void> };
const standings = new Map<string, Standing>();
const FRESH_MS = 20_000;

async function load(companyId: string, deps: SpendDeps, now: number): Promise<void> {
  const db = dbFrom(deps);
  if (!db) return;
  try {
    const { data, error } = await db.rpc('company_ai_spend', { p_company: companyId });
    if (error) throw new Error(error.message);
    const row = (Array.isArray(data) ? data[0] : data) as { spent?: unknown; cap?: unknown } | null;
    const spent = Number(row?.spent);
    const cap = Number(row?.cap);
    if (!Number.isFinite(spent) || !Number.isFinite(cap)) throw new Error('company_ai_spend returned no figures');
    standings.set(companyId, { spent, cap, at: now });
  } catch (err) {
    // The check failing must not take every AI feature down with it: keep the
    // last known standing (if any) and try again on the next call.
    console.error('ai spend: cap check failed, call allowed', err instanceof Error ? err.message : err);
  }
}

/** Throws AiCapError when the company has used its AI money for the month. */
export async function assertUnderAiCap(companyId: string | null | undefined, deps: SpendDeps = {}): Promise<void> {
  if (!companyId) return;
  const now = (deps.now ?? Date.now)();
  let standing = standings.get(companyId);
  if (!standing || now - standing.at > FRESH_MS) {
    // Parallel calls share one read.
    const loading = standing?.loading ?? load(companyId, deps, now);
    if (standing) standing.loading = loading;
    else standings.set(companyId, { spent: 0, cap: Infinity, at: 0, loading });
    await loading;
    standing = standings.get(companyId);
    if (standing?.loading === loading) standing.loading = undefined;
  }
  if (standing && standing.spent >= standing.cap) throw new AiCapError();
}

/** Adds a finished call to the worker's running total, ahead of the next read of ai_runs. */
export function noteAiSpend(companyId: string | null | undefined, usd: number | null | undefined): void {
  if (!companyId || !usd) return;
  const standing = standings.get(companyId);
  if (standing) standing.spent += usd;
}

/** Tests only. */
export function resetAiSpend(): void {
  standings.clear();
}

// ---------------------------------------------------------------- ai_runs

export type AiRunRow = {
  task: string;
  tier: 'writer' | 'fast' | 'research';
  model: string;
  companyId?: string | null;
  tokens: TokenCounts;
  webSearches?: number;
  latencyMs: number;
  stopReason?: string | null;
  error?: string | null;
  requestId?: string | null;
};

/**
 * One ai_runs row for a call made outside llm.ts (llm.ts writes its own).
 * Fire and forget: a logging failure is printed, never thrown into the caller.
 */
export function logAiRun(run: AiRunRow, deps: SpendDeps = {}): void {
  const companyId = aiCompanyFor(run.companyId);
  const cost = chargeUsd(run.model, run.tokens, run.webSearches ?? 0);
  noteAiSpend(companyId, cost);
  const write = (async () => {
    try {
      const { error } = (await dbFrom(deps)?.from('ai_runs').insert({
        task: run.task,
        tier: run.tier,
        model: run.model,
        company_id: companyId,
        input_tokens: run.tokens.inputTokens,
        output_tokens: run.tokens.outputTokens,
        cache_read_tokens: run.tokens.cacheReadTokens,
        cache_write_tokens: run.tokens.cacheWriteTokens,
        cost_usd: cost,
        latency_ms: run.latencyMs,
        stop_reason: run.stopReason ?? null,
        error: run.error ? run.error.slice(0, 2000) : null,
        request_id: run.requestId ?? null,
      })) ?? { error: null };
      if (error) console.error('ai spend: ai_runs insert failed', error.message);
    } catch (err) {
      console.error('ai spend: ai_runs insert failed', err);
    }
  })();
  // Keeps the edge worker alive for the insert after the response has gone out.
  (globalThis as { EdgeRuntime?: { waitUntil?(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil?.(write);
}

/** Anthropic's usage object as token counts. */
export function tokensOf(
  u:
    | {
        input_tokens?: number | null;
        output_tokens?: number | null;
        cache_read_input_tokens?: number | null;
        cache_creation_input_tokens?: number | null;
      }
    | null
    | undefined,
): TokenCounts {
  return {
    inputTokens: u?.input_tokens ?? 0,
    outputTokens: u?.output_tokens ?? 0,
    cacheReadTokens: u?.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u?.cache_creation_input_tokens ?? 0,
  };
}
