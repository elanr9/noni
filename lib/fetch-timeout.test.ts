import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { timeoutFor, withTimeout } from './fetch-timeout';

const REST = 'https://x.supabase.co/rest/v1/posts?select=id';

/** A request that never answers, and fails only when it is aborted. */
const hung: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
  });

describe('timeoutFor', () => {
  it('limits reads, writes and sign-in', () => {
    expect(timeoutFor(REST)).toBe(20_000);
    expect(timeoutFor('https://x.supabase.co/auth/v1/token?grant_type=refresh_token')).toBe(20_000);
  });
  it('leaves uploads and functions alone', () => {
    expect(timeoutFor('https://x.supabase.co/storage/v1/object/media/a.mp4')).toBeNull();
    expect(timeoutFor('https://x.supabase.co/functions/v1/brief-fill')).toBeNull();
  });
});

describe('withTimeout', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('fails a request that never answers', async () => {
    const result = withTimeout(hung)(REST).catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await result).toBe('The connection timed out. Try again.');
  });

  it('passes an answer through', async () => {
    const res = new Response('[]');
    const base = vi.fn(async () => res) as unknown as typeof fetch;
    expect(await withTimeout(base)(REST)).toBe(res);
  });

  it('does not limit a request with no time limit', async () => {
    const base = vi.fn(hung) as unknown as typeof fetch;
    let settled = false;
    void withTimeout(base)('https://x.supabase.co/functions/v1/brief-fill').then(
      () => (settled = true),
      () => (settled = true),
    );
    await vi.advanceTimersByTimeAsync(120_000);
    expect(settled).toBe(false);
  });

  it('still honors the caller cancelling', async () => {
    const ctrl = new AbortController();
    const result = withTimeout(hung)(REST, { signal: ctrl.signal }).catch((e: Error) => e.message);
    ctrl.abort();
    expect(await result).toBe('aborted');
  });
});
