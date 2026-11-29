import { describe, expect, it } from 'vitest';

import { creditLine } from './v2-format';

describe('creditLine', () => {
  it('shows sales when the viewer may see them', () => {
    expect(creditLine({ sales: true }, 10200)).toBe('$102 sales');
  });
  it('says nothing without Financials or with nothing credited', () => {
    expect(creditLine({ sales: false }, 10200)).toBeNull();
    expect(creditLine({ sales: true }, 0)).toBeNull();
  });
});
