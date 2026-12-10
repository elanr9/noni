import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));

import { clampCrop, cropRoom, cropWindow } from './model';

describe('slide crop', () => {
  const wide = { width: 1600, height: 900 };
  const tall = { width: 900, height: 2400 };

  it('lets a wide photo be moved to both of its edges without zooming', () => {
    const room = cropRoom(1, wide.width / wide.height);
    expect(room.x).toBeGreaterThan(100);
    expect(room.y).toBe(0);
    expect(cropWindow({ z: 1, x: room.x, y: 0 }, wide).x).toBeCloseTo(0, 5);
    const right = cropWindow({ z: 1, x: -room.x, y: 0 }, wide);
    expect(right.x + right.width).toBeCloseTo(1, 5);
  });

  it('lets a tall photo be moved to its top and bottom', () => {
    const room = cropRoom(1, tall.width / tall.height);
    expect(room.x).toBe(0);
    expect(cropWindow({ z: 1, x: 0, y: room.y }, tall).y).toBeCloseTo(0, 5);
  });

  it('never moves the frame off the photo, at any zoom', () => {
    for (const z of [1, 1.7, 3]) {
      const c = clampCrop({ z, x: 999, y: -999 }, wide.width / wide.height);
      const w = cropWindow(c, wide);
      expect(w.x).toBeCloseTo(0, 5);
      expect(w.y + w.height).toBeCloseTo(1, 5);
    }
  });

  it('keeps a photo of unknown shape inside the frame it fills', () => {
    expect(clampCrop({ z: 1, x: 30, y: 30 })).toEqual({ z: 1, x: 0, y: 0 });
  });
});
