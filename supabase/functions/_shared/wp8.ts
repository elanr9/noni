import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { summarizeItem, type GoldenExample } from './relevance.ts';
import { aiCompany, aiCompanyFor, assertUnderAiCap, logAiRun, tokensOf, withAiCompany } from './ai/spend.ts';

// Handlers name the company their model calls are charged to with these.
export { aiCompany, withAiCompany };

export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-cron-secret, x-noni-guest',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function handleCors(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  return null;
}

export function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/**
 * A 200 JSON response that trickles one space every 15s while work runs, so
 * the app's native fetch (60s idle timeout on iOS) never drops a slow
 * generation. Leading spaces are valid JSON whitespace; failures come back
 * in the body as { error } for the client to throw on.
 */
export function streamJsonResponse(
  work: () => Promise<Record<string, unknown>>,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const beat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(' '));
        } catch {
          clearInterval(beat);
        }
      }, 15000);
      work()
        .catch((e) => ({
          error: e instanceof Error ? e.message : 'request failed',
        }))
        .then((body) => {
          clearInterval(beat);
          try {
            controller.enqueue(encoder.encode(JSON.stringify(body)));
            controller.close();
          } catch {
            // The client already went away; nothing to deliver.
          }
        });
    },
  });
  return new Response(stream, {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export type SseEmit = (event: string, data: Record<string, unknown>) => void;

/** True when the client asked for server sent events instead of one JSON body. */
export function wantsSse(req: Request): boolean {
  return (req.headers.get('accept') ?? '').includes('text/event-stream');
}

/**
 * A server sent events response. Work emits named events as it goes; the
 * resolved object is sent as the final "result" event, a thrown error as an
 * "error" event. A comment line every 10s keeps idle proxies from closing
 * the connection.
 */
export function sseResponse(
  work: (emit: SseEmit) => Promise<Record<string, unknown>>,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true;
      const write = (chunk: string) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          open = false;
        }
      };
      const emit: SseEmit = (event, data) => {
        write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };
      const beat = setInterval(() => write(': keepalive\n\n'), 10000);
      work(emit)
        .then((body) => emit('result', body))
        .catch((e) => {
          emit('error', { message: e instanceof Error ? e.message : 'request failed' });
        })
        .then(() => {
          clearInterval(beat);
          if (!open) return;
          open = false;
          try {
            controller.close();
          } catch {
            // The client already went away.
          }
        });
    },
  });
  return new Response(stream, {
    headers: {
      ...corsHeaders,
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'X-Accel-Buffering': 'no',
    },
  });
}

export function adminClient(): SupabaseClient {
  return createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
}

export type Caller =
  | { kind: 'cron' }
  | {
      kind: 'user';
      userId: string;
      companyId: string;
      role: string;
      platformAdmin: boolean;
      companyAdmin: boolean;
    };

// Cron jobs authenticate with x-cron-secret; app calls carry the user's JWT.
export async function authenticate(
  req: Request,
  admin: SupabaseClient,
): Promise<Caller | null> {
  const cronSecret = Deno.env.get('CRON_SECRET');
  const header = req.headers.get('x-cron-secret');
  if (cronSecret && header && header === cronSecret) return { kind: 'cron' };

  const authHeader = req.headers.get('Authorization') ?? '';
  const { data } = await admin.auth.getUser(authHeader.replace('Bearer ', ''));
  if (!data?.user) return null;
  const { data: profile } = await admin
    .from('profiles')
    .select('active_company_id, role')
    .eq('id', data.user.id)
    .maybeSingle();
  if (!profile) return null;
  const platformAdmin = profile.role === 'admin';
  // company_members is the source of truth; profiles.role only mirrors it.
  // A caller removed from their active company (or left with none) holds no
  // role there and is turned away. The platform admin has no membership.
  let role: string = profile.role;
  if (!platformAdmin) {
    if (!profile.active_company_id) return null;
    const { data: member } = await admin
      .from('company_members')
      .select('role')
      .eq('company_id', profile.active_company_id)
      .eq('profile_id', data.user.id)
      .is('removed_at', null)
      .maybeSingle();
    if (!member) return null;
    role = member.role as string;
  }
  // Platform admin and company admin inherit campaign manager powers inside
  // their company; platform-only endpoints gate on platformAdmin, company
  // admin-only endpoints gate on companyAdmin.
  return {
    kind: 'user',
    userId: data.user.id,
    companyId: profile.active_company_id,
    role: platformAdmin || role === 'company_admin' ? 'campaign_manager' : role,
    platformAdmin,
    companyAdmin: role === 'company_admin',
  };
}

// Mirrors the SQL has_permission(): platform admin and company admin pass
// everything, campaign managers need the flag in their company_members row.
export async function hasPermission(
  admin: SupabaseClient,
  caller: {
    userId: string;
    companyId: string;
    platformAdmin: boolean;
    companyAdmin?: boolean;
  },
  key: string,
): Promise<boolean> {
  if (caller.platformAdmin || caller.companyAdmin) return true;
  if (!caller.companyId) return false;
  const { data } = await admin
    .from('company_members')
    .select('permissions')
    .eq('company_id', caller.companyId)
    .eq('profile_id', caller.userId)
    .is('removed_at', null)
    .maybeSingle();
  const permissions = data?.permissions as Record<string, unknown> | undefined;
  return permissions?.[key] === true;
}

/**
 * Which model a call runs on. draft is the writer (ANTHROPIC_MODEL); fast is
 * extraction and small rewrites (ANTHROPIC_FAST_MODEL, Haiku by default);
 * research is the web search deep dive (ANTHROPIC_RESEARCH_MODEL).
 */
export type ClaudeTier = 'draft' | 'fast' | 'research';

export function claudeModel(tier: ClaudeTier = 'draft'): string {
  if (tier === 'fast') return Deno.env.get('ANTHROPIC_FAST_MODEL') ?? 'claude-haiku-4-5';
  if (tier === 'research') {
    return Deno.env.get('ANTHROPIC_RESEARCH_MODEL') ?? 'claude-sonnet-5-5';
  }
  return Deno.env.get('ANTHROPIC_MODEL') ?? 'claude-sonnet-5-5';
}

export type AskClaudeOptions = {
  tier?: ClaudeTier;
  /**
   * The company the call is charged to under the monthly AI cap. Left out,
   * it is the company the request handler named with aiCompany().
   */
  companyId?: string | null;
  /** Name of the job in ai_runs. */
  task?: string;
  /**
   * Stable per company text that leads the user message (brand docs,
   * playbooks). It is cached with the system prompt, so a week of drafts and
   * every validation retry pay about a tenth for it after the first call.
   */
  cachedPrefix?: string | string[];
  /**
   * Send cachedPrefix as the leading system block(s), each cached, before the
   * per call system text. The cache matches by prefix, so callers whose
   * system text varies per call (write-deck modes) still reuse the brand
   * docs. Off by default: the prefix leads the user message.
   */
  prefixInSystem?: boolean;
  /**
   * Abort the request after this many ms (the body read included), so a
   * caller with its own deadline never waits on a stuck connection.
   */
  timeoutMs?: number;
};

/** system and messages for one call, with cache breakpoints placed per options. */
function claudePayload(system: string, user: string, options: AskClaudeOptions) {
  // Cache breakpoints: the system prompt, then the stable prefix. Short
  // prompts under the model's minimum simply do not cache; nothing breaks.
  const cache = { type: 'ephemeral' as const };
  const prefix = (Array.isArray(options.cachedPrefix) ? options.cachedPrefix : [options.cachedPrefix ?? '']).filter((t) => t.trim());
  if (options.prefixInSystem && prefix.length) {
    // At most 4 breakpoints per request: up to 3 prefix blocks plus the system.
    const blocks = prefix.length > 3 ? [...prefix.slice(0, 2), prefix.slice(2).join('\n\n')] : prefix;
    return {
      system: [
        ...blocks.map((text) => ({ type: 'text' as const, text, cache_control: cache })),
        { type: 'text' as const, text: system, cache_control: cache },
      ],
      messages: [{ role: 'user' as const, content: user }],
    };
  }
  const userContent = prefix.length
    ? [
        { type: 'text' as const, text: prefix.join('\n\n'), cache_control: cache },
        { type: 'text' as const, text: user },
      ]
    : user;
  return {
    system: [{ type: 'text' as const, text: system, cache_control: cache }],
    messages: [{ role: 'user' as const, content: userContent }],
  };
}

type ClaudeUsage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
};

/**
 * Draft calls want the answer, not a reasoning pass: Sonnet 5 and newer
 * think by default and can spend the whole max_tokens budget thinking,
 * returning no text at all. Turn it off where the model allows, and drop
 * effort to the floor where it cannot be turned off.
 */
function noThinking(model: string): Record<string, unknown> {
  if (/sonnet-5-5/.test(model)) return { thinking: { type: 'between_tools' } };
  if (/opus-5-5|fable|mythos/.test(model)) return { output_config: { effort: 'low' } };
  return { thinking: { type: 'disabled' } };
}

const RUN_TIER = { draft: 'writer', fast: 'fast', research: 'research' } as const;

/** Prints the usage and writes the ai_runs row the monthly AI cap is counted from. */
function logUsage(
  label: string,
  model: string,
  usage: ClaudeUsage | undefined,
  run: { options?: AskClaudeOptions; started: number; webSearches?: number; error?: string },
) {
  logAiRun({
    task: run.options?.task ?? `legacy.${label.split(' ')[0]}`,
    tier: RUN_TIER[run.options?.tier ?? 'draft'],
    model,
    companyId: run.options?.companyId,
    tokens: tokensOf(usage),
    webSearches: run.webSearches,
    latencyMs: Date.now() - run.started,
    error: run.error,
  });
  if (!usage) return;
  console.log(
    `claude ${label} ${model} in=${usage.input_tokens ?? 0} cache_read=${usage.cache_read_input_tokens ?? 0} cache_write=${usage.cache_creation_input_tokens ?? 0} out=${usage.output_tokens ?? 0}`,
  );
}

export async function askClaude(
  system: string,
  user: string,
  maxTokens = 2048,
  options: AskClaudeOptions = {},
): Promise<string> {
  const apiKey = (Deno.env.get('ANTHROPIC-TEST-KEY') || Deno.env.get('ANTHROPIC_API_KEY')) /* TEMP 2026-12-07: test key first while the main key has no credits; delete the ANTHROPIC-TEST-KEY secret to go back */;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not set');
  const model = claudeModel(options.tier);
  await assertUnderAiCap(aiCompanyFor(options.companyId));
  const started = Date.now();
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      ...noThinking(model),
      ...claudePayload(system, user, options),
    }),
    ...(options.timeoutMs ? { signal: AbortSignal.timeout(options.timeoutMs) } : {}),
  });
  if (!res.ok) {
    throw new Error(`Claude ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as {
    content: Array<{ type: string; text?: string }>;
    usage?: ClaudeUsage;
  };
  logUsage(options.tier ?? 'draft', model, data.usage, { options, started });
  const text = data.content
    .filter((b) => b.type === 'text' && b.text)
    .map((b) => b.text)
    .join('');
  if (!text) {
    throw new Error(`Claude returned no text: ${JSON.stringify(data).slice(0, 1500)}`);
  }
  return text;
}

type StreamEvent = {
  type: string;
  message?: { usage?: ClaudeUsage };
  delta?: { type?: string; text?: string };
  usage?: ClaudeUsage;
  error?: { message?: string };
};

/**
 * askClaude with the Messages API streaming; every text delta is handed to
 * onText as it arrives and the full text is returned at the end.
 */
export async function askClaudeStream(
  system: string,
  user: string,
  maxTokens: number,
  options: AskClaudeOptions & { onText: (delta: string) => void },
): Promise<string> {
  const apiKey = (Deno.env.get('ANTHROPIC-TEST-KEY') || Deno.env.get('ANTHROPIC_API_KEY')) /* TEMP 2026-12-07: test key first while the main key has no credits; delete the ANTHROPIC-TEST-KEY secret to go back */;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not set');
  const model = claudeModel(options.tier);
  await assertUnderAiCap(aiCompanyFor(options.companyId));
  const started = Date.now();
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      stream: true,
      ...noThinking(model),
      ...claudePayload(system, user, options),
    }),
  });
  if (!res.ok || !res.body) {
    throw new Error(`Claude ${res.status}: ${await res.text()}`);
  }
  const usage: ClaudeUsage = {};
  let text = '';
  let buffer = '';
  const handleLine = (line: string) => {
    if (!line.startsWith('data: ')) return;
    const event = JSON.parse(line.slice(6)) as StreamEvent;
    if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
      const delta = event.delta.text ?? '';
      if (delta) {
        text += delta;
        options.onText(delta);
      }
    } else if (event.type === 'message_start' && event.message?.usage) {
      Object.assign(usage, event.message.usage);
    } else if (event.type === 'message_delta' && event.usage) {
      usage.output_tokens = event.usage.output_tokens;
    } else if (event.type === 'error') {
      throw new Error(`Claude stream error: ${event.error?.message ?? 'unknown'}`);
    }
  };
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let failed: string | undefined;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) handleLine(line.trimEnd());
    }
    if (buffer.trim()) handleLine(buffer.trim());
  } catch (err) {
    failed = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    // A stream that breaks part way is still billed for what it wrote.
    logUsage(`${options.tier ?? 'draft'} stream`, model, usage, { options, started, error: failed });
  }
  if (!text) throw new Error('Claude returned no text');
  return text;
}

/**
 * Watches streamed JSON text for one string valued key and forwards its
 * unescaped content as it arrives, so a note can show while the rest of the
 * object is still being written. Returns the delta handler to feed.
 */
export function jsonStringFieldScanner(
  key: string,
  onValue: (delta: string) => void,
): (delta: string) => void {
  const opener = new RegExp(`"${key}"\\s*:\\s*"`);
  let state: 'searching' | 'inside' | 'done' = 'searching';
  let head = '';
  let escaping = false;
  let unicode: string | null = null;
  return (delta: string) => {
    if (state === 'done') return;
    let rest = delta;
    if (state === 'searching') {
      head += delta;
      const match = opener.exec(head);
      if (!match) return;
      state = 'inside';
      rest = head.slice(match.index + match[0].length);
      head = '';
    }
    let out = '';
    for (const ch of rest) {
      if (unicode !== null) {
        unicode += ch;
        if (unicode.length === 4) {
          out += String.fromCharCode(parseInt(unicode, 16));
          unicode = null;
        }
        continue;
      }
      if (escaping) {
        escaping = false;
        if (ch === 'n') out += '\n';
        else if (ch === 't') out += '\t';
        else if (ch === 'u') unicode = '';
        else out += ch;
        continue;
      }
      if (ch === '\\') {
        escaping = true;
        continue;
      }
      if (ch === '"') {
        state = 'done';
        break;
      }
      out += ch;
    }
    if (out) onValue(out);
  };
}

export type ResearchSource = { url: string; title: string };

type ResearchBlock = {
  type: string;
  text?: string;
  content?: unknown;
};

/**
 * One research turn with Anthropic's server side web search. The search loop
 * runs on Anthropic's side; a pause_turn is resumed by resending the
 * assistant turn. max_uses caps what a single run can spend on searches.
 */
export async function askClaudeResearch(
  system: string,
  user: string,
  options: { maxSearches?: number; maxTokens?: number; companyId?: string | null; task?: string } = {},
): Promise<{ text: string; sources: ResearchSource[] }> {
  const apiKey = (Deno.env.get('ANTHROPIC-TEST-KEY') || Deno.env.get('ANTHROPIC_API_KEY')) /* TEMP 2026-12-07: test key first while the main key has no credits; delete the ANTHROPIC-TEST-KEY secret to go back */;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not set');
  const model = claudeModel('research');
  const messages: Array<{ role: 'user' | 'assistant'; content: unknown }> = [
    { role: 'user', content: user },
  ];
  const sources = new Map<string, ResearchSource>();
  let text = '';
  for (let turn = 0; turn < 4; turn++) {
    await assertUnderAiCap(aiCompanyFor(options.companyId));
    const started = Date.now();
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: options.maxTokens ?? 16000,
        system,
        output_config: { effort: 'medium' },
        fallbacks: 'default',
        tools: [
          {
            type: 'web_search_20260209',
            name: 'web_search',
            max_uses: options.maxSearches ?? 10,
          },
        ],
        messages,
      }),
      signal: AbortSignal.timeout(300000),
    });
    if (!res.ok) throw new Error(`Claude research ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as {
      content: ResearchBlock[];
      stop_reason: string;
      usage?: ClaudeUsage & { server_tool_use?: { web_search_requests?: number } };
    };
    logUsage(
      `research searches=${data.usage?.server_tool_use?.web_search_requests ?? 0}`,
      model,
      data.usage,
      {
        options: { tier: 'research', companyId: options.companyId, task: options.task },
        started,
        webSearches: data.usage?.server_tool_use?.web_search_requests ?? 0,
      },
    );
    for (const block of data.content) {
      if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
        for (const r of block.content as Array<{ url?: string; title?: string }>) {
          if (r.url && !sources.has(r.url)) {
            sources.set(r.url, { url: r.url, title: r.title ?? r.url });
          }
        }
      }
    }
    text = data.content
      .filter((b) => b.type === 'text' && b.text)
      .map((b) => b.text)
      .join('');
    if (data.stop_reason === 'refusal') throw new Error('research was declined');
    if (data.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: data.content });
  }
  return { text, sources: [...sources.values()] };
}

/** Cheap ChatGPT path for light edits (Brand Brain cleanup). */
export async function askOpenAI(
  system: string,
  user: string,
  maxTokens = 2048,
): Promise<string> {
  const apiKey = Deno.env.get('OPENAI_API_KEY');
  if (!apiKey) throw new Error('OPENAI_API_KEY not set');
  const model = Deno.env.get('OPENAI_MODEL') ?? 'gpt-4o-mini';
  await assertUnderAiCap(aiCompanyFor());
  const started = Date.now();
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      temperature: 0.3,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
  };
  const cachedIn = data.usage?.prompt_tokens_details?.cached_tokens ?? 0;
  logAiRun({
    task: 'legacy.openai',
    tier: 'fast',
    model,
    tokens: {
      inputTokens: Math.max(0, (data.usage?.prompt_tokens ?? 0) - cachedIn),
      outputTokens: data.usage?.completion_tokens ?? 0,
      cacheReadTokens: cachedIn,
      cacheWriteTokens: 0,
    },
    latencyMs: Date.now() - started,
  });
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('OpenAI returned an empty response');
  return text;
}

// Vision variant used for carousel slide OCR: image URLs plus a text prompt.
export async function askClaudeVision(
  system: string,
  imageUrls: string[],
  user: string,
  maxTokens = 2048,
): Promise<string> {
  const apiKey = (Deno.env.get('ANTHROPIC-TEST-KEY') || Deno.env.get('ANTHROPIC_API_KEY')) /* TEMP 2026-12-07: test key first while the main key has no credits; delete the ANTHROPIC-TEST-KEY secret to go back */;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not set');
  const model = Deno.env.get('ANTHROPIC_MODEL') ?? 'claude-sonnet-4-5';
  const content = [
    ...imageUrls.map((url) => ({
      type: 'image' as const,
      source: { type: 'url' as const, url },
    })),
    { type: 'text' as const, text: user },
  ];
  await assertUnderAiCap(aiCompanyFor());
  const started = Date.now();
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      ...noThinking(model),
      system,
      messages: [{ role: 'user', content }],
    }),
  });
  if (!res.ok) {
    throw new Error(`Claude ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as {
    content: Array<{ type: string; text?: string }>;
    usage?: ClaudeUsage;
  };
  logUsage('vision', model, data.usage, { options: { task: 'legacy.vision' }, started });
  return data.content
    .filter((b) => b.type === 'text' && b.text)
    .map((b) => b.text)
    .join('');
}

export function parseClaudeJson<T>(text: string): T {
  const stripped = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  const start = stripped.search(/[[{]/);
  if (start === -1) throw new Error('No JSON in Claude response');
  return JSON.parse(stripped.slice(start)) as T;
}

/**
 * No dashes, ever, in anything a viewer or manager reads. Em and en dashes
 * and spaced hyphens become a comma; a hyphen between words becomes a space
 * ("follow-up" reads "follow up"); a hyphen between numbers becomes "to".
 * Bullet dashes at the start of a line are dropped.
 */
export function stripDashes(text: string): string {
  return text
    .replace(/^[ \t]*[-–—]+[ \t]+/gm, '')
    .replace(/(\d)\s*[-–—]\s*(\d)/g, '$1 to $2')
    .replace(/\s*[—–]+\s*/g, ', ')
    .replace(/\s+-{1,3}\s+/g, ', ')
    .replace(/(\w)-(?=\w)/g, '$1 ')
    .replace(/-{2,}/g, ', ')
    .replace(/,\s*,/g, ',')
    .replace(/,\s*([.!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * The document flavor of the same rule: em and en dashes and spaced hyphens
 * become commas, but markdown bullets and hyphenated words are left alone so
 * a playbook keeps its lists.
 */
export function softenDashes(text: string): string {
  return text
    .replace(/(\d)\s*[–—]\s*(\d)/g, '$1 to $2')
    .replace(/[ \t]*[—–]+[ \t]*/g, ', ')
    .replace(/(\S)[ \t]+-{1,3}[ \t]+(?=\S)/g, '$1, ')
    .replace(/,\s*,/g, ',')
    .replace(/,\s*([.!?])/g, '$1');
}

export type BrandDocs = {
  productTruth: string;
  audienceNiche: string;
  voice: string;
  learnings: string;
  /** research-company: the industry, its calendar, insider facts and vocabulary. */
  industryResearch: string;
  /** study-reference: what the winning reference posts have in common. */
  referencePlaybook: string;
};

export type SourcingTerm = {
  term: string;
  kind: 'query' | 'hashtag';
  keepers: number;
  scrapes: number;
};

// Approved claim library row. Product points in briefs must be composed from
// these; the model phrases, it does not invent capability.
export type ProductFeature = {
  id: string;
  name: string;
  what_it_does: string;
  claim: string;
};

export type FeatureScreenshot = {
  id: string;
  url: string;
  shape: 'phone' | 'laptop';
};

export type BrainFeature = {
  id: string;
  name: string;
  sentence: string | null;
  rank: number | null;
  screenshots: FeatureScreenshot[];
};

const FEATURE_BUCKET = 'product-features';
const MAX_FEATURES = 40;
const MAX_SCREENSHOTS_PER_FEATURE = 6;

export function featureScreenshotUrl(admin: SupabaseClient, path: string): string {
  return admin.storage.from(FEATURE_BUCKET).getPublicUrl(path).data.publicUrl;
}

type FeatureScreenshotRow = {
  id: string;
  feature_id: string;
  path: string;
  shape: string | null;
};

export function toFeatureScreenshot(
  admin: SupabaseClient,
  row: FeatureScreenshotRow,
): FeatureScreenshot {
  return {
    id: row.id,
    url: featureScreenshotUrl(admin, row.path),
    shape: row.shape === 'laptop' ? 'laptop' : 'phone',
  };
}

/** A rule distilled from how managers edited AI posts before publishing. */
export type AiLearning = {
  id: string;
  company_id: string | null;
  category: string;
  insight: string;
  confidence: number;
  evidence_count: number;
  examples: Array<{ before: string; after: string }>;
};

const MAX_COMPANY_LEARNINGS = 14;
const MAX_GLOBAL_LEARNINGS = 8;

export async function loadLearnings(
  admin: SupabaseClient,
  companyId: string,
): Promise<AiLearning[]> {
  const [{ data: own }, { data: global }] = await Promise.all([
    admin
      .from('ai_learnings')
      .select('id, company_id, category, insight, confidence, evidence_count, examples')
      .eq('company_id', companyId)
      .eq('active', true)
      .order('confidence', { ascending: false })
      .order('evidence_count', { ascending: false })
      .limit(MAX_COMPANY_LEARNINGS),
    admin
      .from('ai_learnings')
      .select('id, company_id, category, insight, confidence, evidence_count, examples')
      .is('company_id', null)
      .eq('active', true)
      .order('confidence', { ascending: false })
      .order('evidence_count', { ascending: false })
      .limit(MAX_GLOBAL_LEARNINGS),
  ]);
  const rows = [...(own ?? []), ...(global ?? [])] as Array<
    Omit<AiLearning, 'examples'> & { examples: unknown }
  >;
  return rows.map((r) => ({
    ...r,
    confidence: Number(r.confidence),
    examples: Array.isArray(r.examples)
      ? (r.examples as Array<{ before?: unknown; after?: unknown }>)
          .filter((e) => typeof e.before === 'string' && typeof e.after === 'string')
          .map((e) => ({ before: String(e.before), after: String(e.after) }))
      : [],
  }));
}

export type BrandContext = {
  companyName: string;
  /** What creators call the product out loud. settings.product_name, else the company name. */
  productName: string;
  tone: string | null;
  audience: string | null;
  products: string | null;
  pillars: string[];
  buyingPath: string | null;
  handles: { instagram?: string; tiktok?: string };
  vertical: string | null;
  referenceHandles: string[];
  docs: BrandDocs;
  sourcingTerms: SourcingTerm[];
  approvedClaims: ProductFeature[];
  features: BrainFeature[];
  hashtagBank: string[];
  bannedPhrases: string[];
  learnings: AiLearning[];
};

const DOC_KIND_TO_KEY: Record<string, keyof BrandDocs> = {
  product_truth: 'productTruth',
  audience_niche: 'audienceNiche',
  voice: 'voice',
  learnings: 'learnings',
  industry_research: 'industryResearch',
  reference_playbook: 'referencePlaybook',
};

export async function loadBrandContext(
  admin: SupabaseClient,
  companyId: string,
): Promise<BrandContext> {
  const [
    { data: company },
    { data: brand },
    { data: docs },
    { data: claims },
    { data: featureRows },
    { data: screenshotRows },
    learnings,
  ] =
    await Promise.all([
      admin.from('companies').select('name, settings').eq('id', companyId).single(),
      admin
        .from('brand_profiles')
        .select(
          'tone, audience, products, content_pillars, buying_path, sourcing, hashtag_bank, banned_phrases',
        )
        .eq('company_id', companyId)
        .maybeSingle(),
      admin
        .from('brand_docs')
        .select('kind, content')
        .eq('company_id', companyId),
      admin
        .from('product_features')
        .select('id, name, what_it_does, claim')
        .eq('company_id', companyId)
        .eq('approved', true)
        .eq('rejected', false),
      admin
        .from('brain_features')
        .select('id, name, sentence, rank')
        .eq('company_id', companyId)
        .order('rank', { ascending: true, nullsFirst: false }),
      admin
        .from('feature_screenshots')
        .select('id, feature_id, path, shape, sort_order')
        .eq('company_id', companyId)
        .order('sort_order', { ascending: true }),
      loadLearnings(admin, companyId).catch(() => [] as AiLearning[]),
    ]);
  const screenshotsByFeature = new Map<string, FeatureScreenshot[]>();
  for (const row of (screenshotRows ?? []) as FeatureScreenshotRow[]) {
    const list = screenshotsByFeature.get(row.feature_id) ?? [];
    if (list.length >= MAX_SCREENSHOTS_PER_FEATURE) continue;
    list.push(toFeatureScreenshot(admin, row));
    screenshotsByFeature.set(row.feature_id, list);
  }
  const features: BrainFeature[] = [];
  for (const row of (featureRows ?? []) as Array<{
    id: string;
    name: string;
    sentence: string | null;
    rank: number | null;
  }>) {
    const screenshots = screenshotsByFeature.get(row.id);
    if (!screenshots?.length) continue;
    features.push({
      id: row.id,
      name: row.name,
      sentence: row.sentence ?? null,
      rank: row.rank ?? null,
      screenshots,
    });
    if (features.length >= MAX_FEATURES) break;
  }
  const settings = (company?.settings ?? {}) as {
    handles?: { instagram?: string; tiktok?: string };
    vertical?: string;
    ugc_reference_handles?: string[];
    product_name?: string;
  };
  const products = brand?.products as { description?: string } | null;
  const brandDocs: BrandDocs = {
    productTruth: '',
    audienceNiche: '',
    voice: '',
    learnings: '',
    industryResearch: '',
    referencePlaybook: '',
  };
  for (const row of docs ?? []) {
    const key = DOC_KIND_TO_KEY[row.kind as string];
    if (key) brandDocs[key] = (row.content as string) ?? '';
  }
  const sourcing = (brand?.sourcing ?? {}) as { terms?: SourcingTerm[] };
  const companyName = company?.name ?? 'the brand';
  return {
    companyName,
    productName: settings.product_name?.trim() || companyName,
    tone: brand?.tone ?? null,
    audience: brand?.audience ?? null,
    products: products?.description ?? null,
    pillars: Array.isArray(brand?.content_pillars)
      ? (brand.content_pillars as string[])
      : [],
    buyingPath: brand?.buying_path ?? null,
    handles: settings.handles ?? {},
    vertical: settings.vertical ?? null,
    referenceHandles: Array.isArray(settings.ugc_reference_handles)
      ? settings.ugc_reference_handles
      : [],
    docs: brandDocs,
    sourcingTerms: Array.isArray(sourcing.terms) ? sourcing.terms : [],
    approvedClaims: (claims ?? []) as ProductFeature[],
    features,
    hashtagBank: Array.isArray(brand?.hashtag_bank)
      ? (brand.hashtag_bank as string[])
      : [],
    bannedPhrases: Array.isArray(brand?.banned_phrases)
      ? (brand.banned_phrases as string[])
      : [],
    learnings,
  };
}

// Fallback context assembled from the legacy brand_profiles fields, used in
// prompts whenever a brand doc has not been written yet.
export function legacyBrandLines(brand: BrandContext): string {
  return [
    `Brand: ${brand.companyName}`,
    brand.vertical ? `Vertical: ${brand.vertical.replace(/_/g, ' ')}` : null,
    brand.tone ? `Voice/tone: ${brand.tone}` : null,
    brand.audience ? `Audience: ${brand.audience}` : null,
    brand.products ? `Product: ${brand.products}` : null,
    brand.pillars.length ? `Content pillars: ${brand.pillars.join(', ')}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

// The audience document drives sourcing and the relevance gate.
export function audienceDoc(brand: BrandContext): string {
  if (brand.docs.audienceNiche.trim()) return brand.docs.audienceNiche;
  return legacyBrandLines(brand);
}

// Few-shot examples for the relevance gate, balanced across keeps and kills.
export async function loadGoldenExamples(
  admin: SupabaseClient,
  companyId: string,
  limit = 16,
): Promise<GoldenExample[]> {
  const { data } = await admin
    .from('trend_items')
    .select('label, label_reason, format, caption, transcript, slide_texts, author_handle')
    .eq('company_id', companyId)
    .eq('is_golden', true)
    .not('label', 'is', null)
    .order('scraped_at', { ascending: false })
    .limit(60);
  const rows = data ?? [];
  const perSide = Math.ceil(limit / 2);
  const pick = (label: 'keep' | 'kill') =>
    rows
      .filter((r) => r.label === label)
      .slice(0, perSide)
      .map((r) => ({
        label,
        reason: (r.label_reason as string | null) ?? null,
        summary: summarizeItem({
          format: r.format as string | null,
          caption: r.caption as string | null,
          transcript: r.transcript as string | null,
          slideTexts: Array.isArray(r.slide_texts) ? (r.slide_texts as string[]) : null,
          authorHandle: r.author_handle as string | null,
        }),
      }));
  return [...pick('keep'), ...pick('kill')];
}

export type TrendForPrompt = {
  platform: string | null;
  hook: string | null;
  transcript: string | null;
  why_it_works: string | null;
  views: number | null;
  format?: string | null;
  caption?: string | null;
  slide_texts?: unknown;
  remake_mode?: string | null;
  remake_reason?: string | null;
};

export type TaskFormat = 'video' | 'photo_carousel';

export type TaskDraft = {
  title: string;
  hook: string;
  script: string;
  caption: string;
  brief: string;
  format: TaskFormat;
  estimatedSeconds: number;
};

// ~150 spoken words per minute, clamped to a believable shoot length.
function estimateSeconds(script: string): number {
  const words = script.trim().split(/\s+/).filter(Boolean).length;
  const seconds = Math.round((words / 150) * 60);
  return Math.min(90, Math.max(20, seconds));
}

const BUYING_PATH_CTA: Record<string, string> = {
  link_in_bio: 'send viewers to the link in bio',
  dms: 'tell viewers to DM the account',
  website: 'point viewers to the website',
};

type RawDraft = {
  title: string;
  hook: string;
  script: string;
  caption: string;
  brief: string;
  format: string;
};

export async function generateTaskDraft(
  brand: BrandContext,
  trend: TrendForPrompt | null,
): Promise<TaskDraft> {
  const system = `You write UGC content briefs for creators posting on TikTok and Instagram. You always answer with a single JSON object: {"title": string, "hook": string, "script": string, "caption": string, "brief": string, "format": "video" | "photo_carousel"}. The title is a short punchy task name a creator scans in a feed (under 8 words). The hook is the first spoken line, under 12 words, engineered to stop scrolling. The script is roughly 60 seconds spoken aloud, written in the brand voice, first person, no camera directions, split into 3 or 4 short paragraphs separated by blank lines, and the first paragraph starts with the hook. The caption is under 200 characters with a clear call to action. The brief is one or two plain sentences telling the creator what this post is and why they are making it, like a short job description (no script text). The format is "photo_carousel" only when the idea is clearly a text-on-image slideshow (lists, tips, before/after stills); otherwise "video". Plain language only, no hashtag spam (2 hashtags max).`;

  // Selective doc injection: drafts get Product Truth + Voice + Learnings.
  // The audience doc belongs to sourcing and the gate, not here.
  const docBlocks: string[] = [`Brand: ${brand.companyName}`];
  if (brand.docs.productTruth.trim()) {
    docBlocks.push(`Product truth:\n${brand.docs.productTruth.trim()}`);
  }
  if (brand.docs.voice.trim()) {
    docBlocks.push(`Voice:\n${brand.docs.voice.trim()}`);
  }
  if (brand.docs.learnings.trim()) {
    docBlocks.push(`What has worked so far:\n${brand.docs.learnings.trim()}`);
  }
  if (docBlocks.length === 1) docBlocks.push(legacyBrandLines(brand));
  if (brand.buyingPath) {
    docBlocks.push(`CTA: ${BUYING_PATH_CTA[brand.buyingPath] ?? brand.buyingPath}`);
  }

  const slideTexts =
    trend && Array.isArray(trend.slide_texts)
      ? (trend.slide_texts as string[]).filter((s) => typeof s === 'string')
      : [];

  const remakeLine =
    trend?.remake_mode === 'beat_for_beat'
      ? 'Remake mode: BEAT FOR BEAT. This post wins on format. Keep its structure, timing, and visual concept intact and swap in this brand and its people; deviating from the format kills it.'
      : 'Remake mode: STRUCTURE ONLY. This post wins on the idea. Take the hook style and skeleton, then rewrite the body entirely in the brand voice. Copying it verbatim makes the brand look like a knockoff.';

  const trendLines = trend
    ? [
        '',
        `Base the brief on this trending ${trend.platform ?? 'social'} ${trend.format === 'carousel' ? 'photo slideshow' : 'post'} (${trend.views ?? 'unknown'} views):`,
        trend.hook ? `Its hook: ${trend.hook}` : null,
        trend.why_it_works ? `Why it works: ${trend.why_it_works}` : null,
        trend.caption ? `Caption: ${trend.caption.slice(0, 400)}` : null,
        slideTexts.length
          ? `Slide texts: ${slideTexts.map((s, i) => `[${i + 1}] ${s}`).join(' ')}`
          : null,
        trend.transcript ? `Transcript: ${trend.transcript.slice(0, 2000)}` : null,
        remakeLine,
        trend.remake_reason ? `Mode reason: ${trend.remake_reason}` : null,
        trend.format === 'carousel'
          ? 'The source is a photo slideshow, so use format "photo_carousel" and write the script as slide-by-slide overlay text (one short paragraph per slide).'
          : null,
        'Do not mention the original creator.',
      ].filter((l): l is string => l !== null)
    : ['', 'No trend reference. Draft an original brief from one of the content pillars.'];

  const raw = await askClaude(system, [...docBlocks, ...trendLines].join('\n\n'));
  const draft = parseClaudeJson<RawDraft>(raw);
  if (!draft.title || !draft.script || !draft.caption) {
    throw new Error('Claude returned an incomplete task draft');
  }
  return {
    title: stripDashes(draft.title),
    hook: stripDashes(draft.hook ?? ''),
    script: stripDashes(draft.script),
    caption: stripDashes(draft.caption),
    brief: stripDashes(draft.brief ?? ''),
    format: draft.format === 'photo_carousel' ? 'photo_carousel' : 'video',
    estimatedSeconds: estimateSeconds(draft.script),
  };
}
