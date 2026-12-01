// deno test --no-lock --node-modules-dir=none --allow-env _shared/ai/spend_test.ts
import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import {
  AiCapError,
  aiCompany,
  aiCompanyFor,
  assertUnderAiCap,
  chargeUsd,
  estimateCostUsd,
  isAiCapError,
  logAiRun,
  noteAiSpend,
  resetAiSpend,
  withAiCompany,
} from './spend.ts';

function fakeDb(standing: { spent: number; cap: number }, opts: { fail?: boolean } = {}) {
  const calls = { rpc: 0, rows: [] as Record<string, unknown>[] };
  const db = {
    rpc: (_fn: string, _args: unknown) => {
      calls.rpc++;
      return Promise.resolve(opts.fail ? { data: null, error: { message: 'down' } } : { data: [{ ...standing }], error: null });
    },
    from: (_table: string) => ({
      insert: (row: Record<string, unknown>) => {
        calls.rows.push(row);
        return Promise.resolve({ error: null });
      },
    }),
  };
  // deno-lint-ignore no-explicit-any
  return { db: db as any, calls };
}

const tokens = { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

Deno.test('under the cap a call goes through, at the cap it is refused', async () => {
  resetAiSpend();
  const under = fakeDb({ spent: 9.99, cap: 10 });
  await assertUnderAiCap('a', { supabase: under.db });
  const at = fakeDb({ spent: 10, cap: 10 });
  const err = await assertRejects(() => assertUnderAiCap('b', { supabase: at.db }), AiCapError);
  assertEquals(isAiCapError(err), true);
  assertEquals(err.message, 'Monthly AI limit reached');
});

Deno.test('no company means no cap and no read', async () => {
  resetAiSpend();
  const { db, calls } = fakeDb({ spent: 99, cap: 10 });
  await assertUnderAiCap(null, { supabase: db });
  assertEquals(calls.rpc, 0);
});

Deno.test('spend noted in the worker trips the cap before the next read', async () => {
  resetAiSpend();
  const { db, calls } = fakeDb({ spent: 9, cap: 10 });
  let now = 1_000_000;
  const deps = { supabase: db, now: () => now };
  await assertUnderAiCap('a', deps);
  noteAiSpend('a', 0.6);
  await assertUnderAiCap('a', deps);
  noteAiSpend('a', 0.6);
  await assertRejects(() => assertUnderAiCap('a', deps), AiCapError);
  assertEquals(calls.rpc, 1);
  // Past the fresh window the database is read again and wins.
  now += 21_000;
  await assertUnderAiCap('a', deps);
  assertEquals(calls.rpc, 2);
});

Deno.test('parallel calls share one read', async () => {
  resetAiSpend();
  const { db, calls } = fakeDb({ spent: 0, cap: 10 });
  await Promise.all(Array.from({ length: 8 }, () => assertUnderAiCap('a', { supabase: db })));
  assertEquals(calls.rpc, 1);
});

Deno.test('a failed check lets the call through', async () => {
  resetAiSpend();
  const { db } = fakeDb({ spent: 99, cap: 10 }, { fail: true });
  await assertUnderAiCap('a', { supabase: db });
});

Deno.test('a raised cap lifts the block after the fresh window', async () => {
  resetAiSpend();
  const standing = { spent: 12, cap: 10 };
  const { db } = fakeDb(standing);
  let now = 5_000_000;
  const deps = { supabase: db, now: () => now };
  await assertRejects(() => assertUnderAiCap('a', deps), AiCapError);
  // fakeDb copies the object on each read, so swap in a new one.
  const raised = fakeDb({ spent: 12, cap: 50 });
  now += 21_000;
  await assertUnderAiCap('a', { supabase: raised.db, now: () => now });
});

Deno.test('prices: known models, longest prefix first, unknown at the ceiling, searches added', () => {
  assertEquals(estimateCostUsd('claude-opus-5-5', tokens), 4);
  assertEquals(estimateCostUsd('claude-opus-4-8', tokens), 5);
  assertEquals(estimateCostUsd('claude-sonnet-5-5', tokens), 2);
  assertEquals(estimateCostUsd('claude-sonnet-4-5', tokens), 3);
  assertEquals(estimateCostUsd('claude-haiku-4-5', tokens), 1);
  assertEquals(estimateCostUsd('claude-fable-5-2', tokens), 8);
  assertEquals(estimateCostUsd('gpt-4o-mini', tokens), 0.15);
  assertEquals(estimateCostUsd('some-other-model', tokens), null);
  assertEquals(chargeUsd('some-other-model', tokens), 10);
  assertEquals(chargeUsd('claude-opus-5-5', tokens, 3), 4.03);
});

Deno.test('the handler names the company and an explicit one wins', async () => {
  assertEquals(aiCompanyFor(), null);
  await withAiCompany('scoped', async () => {
    await Promise.resolve();
    assertEquals(aiCompanyFor(), 'scoped');
    assertEquals(aiCompanyFor('explicit'), 'explicit');
    assertEquals(aiCompanyFor(null), 'scoped');
  });
  assertEquals(aiCompanyFor(), null);
  await (async () => {
    aiCompany('entered');
    await Promise.resolve();
    assertEquals(aiCompanyFor(), 'entered');
  })();
});

Deno.test('logAiRun writes the row for the scoped company and adds to its total', async () => {
  resetAiSpend();
  const { db, calls } = fakeDb({ spent: 9.5, cap: 10 });
  const deps = { supabase: db };
  await withAiCompany('a', async () => {
    await assertUnderAiCap('a', deps);
    logAiRun({ task: 'legacy.draft', tier: 'writer', model: 'claude-sonnet-5-5', tokens, latencyMs: 5 }, deps);
    await new Promise((r) => setTimeout(r, 0));
    assertEquals(calls.rows.length, 1);
    assertEquals(calls.rows[0].company_id, 'a');
    assertEquals(calls.rows[0].cost_usd, 2);
    await assertRejects(() => assertUnderAiCap('a', deps), AiCapError);
  });
});
