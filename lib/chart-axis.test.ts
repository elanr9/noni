import { expect, test, vi } from 'vitest';
vi.mock('../theme/v2', () => ({ color: {} }));
import { niceTicks, roundStep } from '../components/admin/v2/analytics/series';
test('axis steps are whole and cover the top at any size', () => {
  for (let e = 0; e < 10; e++) for (const m of [1, 1.3, 2.6, 3.2, 4.9, 7, 9.9]) {
    const max = Math.round(m * 10 ** e);
    const t = niceTicks(max);
    expect(t[t.length - 1]).toBeGreaterThanOrEqual(max);
    expect(t.length).toBeLessThanOrEqual(5);
    expect(t.every(Number.isInteger)).toBe(true);
    for (const k of [1, 2, 3, 4]) { const s = roundStep(max / k); expect(Number.isInteger(s)).toBe(true); expect(s * k).toBeGreaterThanOrEqual(max); }
  }
});
