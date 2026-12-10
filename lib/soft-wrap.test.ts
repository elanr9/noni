import { describe, expect, it } from 'vitest';

import { joinSoftLine, softLineStarts } from './soft-wrap';

describe('soft wrapped lines', () => {
  it('finds the lines that wrapped on their own', () => {
    expect(softLineStarts('#1: Best clip first', ['#1: Best clip ', 'first'])).toEqual([14]);
    expect(softLineStarts('best tips\nfirst', ['best tips\n', 'first'])).toEqual([]);
    expect(softLineStarts('one two three four', ['one two ', 'three ', 'four'])).toEqual([8, 14]);
  });

  it('reads nothing from a layout of other text', () => {
    expect(softLineStarts('#1: Best clipfirst', ['#1: Best clip ', 'first'])).toBeNull();
    expect(softLineStarts('abc def', ['abc '])).toBeNull();
  });

  it('joins a wrapped line to the one above on backspace', () => {
    expect(joinSoftLine('#1: Best clip first', '#1: Best clipfirst', [14])).toBe('#1: Best clipfirst');
  });

  it('pins the other wraps as returns', () => {
    expect(joinSoftLine('one two three four', 'one two threefour', [8, 14])).toBe('one two\nthreefour');
    expect(joinSoftLine('one two three four', 'one twothree four', [8, 14])).toBe('one twothree\nfour');
  });

  it('leaves every other change alone', () => {
    // A space inside a line.
    expect(joinSoftLine('#1: Best clip first', '#1:Best clip first', [14])).toBeNull();
    // A letter, a typed character, a cut of several.
    expect(joinSoftLine('#1: Best clip first', '#1: Best clip irst', [14])).toBeNull();
    expect(joinSoftLine('#1: Best clip first', '#1: Best clip  first', [14])).toBeNull();
    expect(joinSoftLine('#1: Best clip first', '#1: Best first', [14])).toBeNull();
    // A typed return is already one character: the field joins it itself.
    expect(joinSoftLine('best tips\nfirst', 'best tipsfirst', [])).toBeNull();
  });
});
