// A request that never answers must fail, not hang: a phone that changes
// network or comes back from the background can leave a request open forever,
// and every screen waiting on it stays on its loading state. Reads, writes and
// sign-in calls get a time limit. Uploads and the AI functions run long on
// purpose and are left alone.

const LIMIT_MS = 20_000;

/** The time limit for a request, or null when it may run as long as it needs. */
export function timeoutFor(url: string): number | null {
  return url.includes('/rest/v1/') || url.includes('/auth/v1/') ? LIMIT_MS : null;
}

function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

export function withTimeout(base: typeof fetch, limit: (url: string) => number | null = timeoutFor): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const ms = limit(urlOf(input));
    if (ms === null) return base(input, init);

    const ctrl = new AbortController();
    const outer = init?.signal ?? null;
    if (outer) {
      if (outer.aborted) ctrl.abort();
      else outer.addEventListener('abort', () => ctrl.abort(), { once: true });
    }
    let timedOut = false;
    // The timer is left running after the headers arrive, so a body that
    // stalls is cut off too. Aborting a request that has finished does nothing.
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, ms);
    try {
      return await base(input, { ...init, signal: ctrl.signal });
    } catch (e) {
      clearTimeout(timer);
      if (timedOut) throw new Error('The connection timed out. Try again.');
      throw e;
    }
  }) as typeof fetch;
}
