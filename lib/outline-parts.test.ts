import { describe, expect, it } from 'vitest';

import { outlineNotesWithCta, outlineParts } from './brief-library';

describe('outline notes and call to action', () => {
  it('reads the call to action apart from the notes', () => {
    expect(outlineParts('Video on study habits\nCTA: Link in bio')).toEqual({ notes: 'Video on study habits', cta: 'Link in bio' });
    expect(outlineParts('Film it outside\nKeep it short\nCTA: Try it free')).toEqual({ notes: 'Film it outside\nKeep it short', cta: 'Try it free' });
  });

  it('has no notes when only the call to action was written', () => {
    expect(outlineParts('CTA: Link in bio')).toEqual({ notes: '', cta: 'Link in bio' });
    expect(outlineNotesWithCta('', 'Link in bio')).toBe('CTA: Link in bio');
  });

  it('has no call to action on an outline saved before it was asked', () => {
    expect(outlineParts('Video on study habits')).toEqual({ notes: 'Video on study habits', cta: '' });
    expect(outlineParts('')).toEqual({ notes: '', cta: '' });
  });

  it('gives back what was saved', () => {
    const saved = outlineNotesWithCta('Film it outside', ' Try it free ');
    expect(outlineParts(saved)).toEqual({ notes: 'Film it outside', cta: 'Try it free' });
  });
});
