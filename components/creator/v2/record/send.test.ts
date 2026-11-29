import { describe, expect, it } from 'vitest';

import { emptyVideoDocument, type Block, type VideoDocument } from '../../../../lib/edit-document';
import { missingTarget, sendProgress, sendStep } from './send';

const block = (id: string, assetId: string): Block => ({ id, layout: 'single', cells: [{ id: `c${id}`, assetId, inMs: 0, outMs: 2000, speed: 1, muted: false, crop: null }] });

function doc(): VideoDocument {
  return {
    ...emptyVideoDocument(),
    blocks: [block('A', 'a1'), block('B', 'a2'), block('C', 'a3')],
    overlays: [{ kind: 'image', id: 'pic', assetId: 'p1', x: 0.5, y: 0.5, width: 0.4, startMs: 0, endMs: 1000 }],
  };
}

describe('sendStep', () => {
  it('counts the clip in flight, never past the total', () => {
    expect(sendStep('uploading', 0, 3, 0)).toBe('Uploading 1 of 3');
    expect(sendStep('uploading', 2, 3, 0)).toBe('Uploading 3 of 3');
    expect(sendStep('uploading', 3, 3, 0)).toBe('Uploading 3 of 3');
    expect(sendStep('uploading', 0, 0, 0)).toBe('Uploading');
  });

  it('says when uploads stopped', () => {
    expect(sendStep('uploading', 1, 3, 1)).toBe('A clip did not upload');
    expect(sendStep('uploading', 1, 3, 2)).toBe('2 clips did not upload');
  });

  it('names the later steps', () => {
    expect(sendStep('saving', 3, 3, 0)).toBe('Saving');
    expect(sendStep('sending', 3, 3, 0)).toBe('Sending');
  });
});

describe('sendProgress', () => {
  it('only ever moves forward through a send', () => {
    const steps = [sendProgress('uploading', 0, 3), sendProgress('uploading', 1, 3), sendProgress('uploading', 3, 3), sendProgress('saving', 3, 3), sendProgress('sending', 3, 3)];
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1]);
    expect(Math.max(...steps)).toBeLessThan(1);
  });

  it('stays in range for odd counts', () => {
    expect(sendProgress('uploading', 9, 3)).toBeCloseTo(0.7);
    expect(sendProgress('uploading', -2, 3)).toBe(0);
    expect(sendProgress('idle', 0, 0)).toBe(0);
  });
});

describe('missingTarget', () => {
  it('names the first clip this phone lost', () => {
    expect(missingTarget(doc(), ['a3', 'a2'])).toEqual({ label: 'Clip 2', blockId: 'B', overlayId: null });
  });

  it('points at a lost picture when every clip is fine', () => {
    expect(missingTarget(doc(), ['p1'])).toEqual({ label: 'A picture', blockId: null, overlayId: 'pic' });
  });

  it('answers nothing when what is missing is not used', () => {
    expect(missingTarget(doc(), ['unused'])).toBeNull();
    expect(missingTarget(doc(), [])).toBeNull();
  });
});
