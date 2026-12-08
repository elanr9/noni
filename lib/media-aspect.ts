// The real shape of a picture, measured once per link and remembered, so a
// screenshot is drawn and placed at its own width and height everywhere.
import { useEffect, useState } from 'react';
import { Image } from 'react-native';

const known = new Map<string, number>();
const asked = new Map<string, Promise<number | null>>();

function measurable(src: string | null | undefined): src is string {
  return !!src && /^(file:|ph:|assets-library:|content:|https?:|data:)/.test(src);
}

/** Width over height when it has been measured, else null. */
export function knownAspect(src: string | null | undefined): number | null {
  return src ? (known.get(src) ?? null) : null;
}

/** Width over height of the picture at `src`; null when it cannot be read. Asked for once. */
export function measureAspect(src: string | null | undefined): Promise<number | null> {
  if (!measurable(src)) return Promise.resolve(null);
  const have = known.get(src);
  if (have) return Promise.resolve(have);
  let p = asked.get(src);
  if (!p) {
    p = new Promise<number | null>((resolve) => {
      Image.getSize(
        src,
        (w, h) => {
          if (w > 0 && h > 0) known.set(src, w / h);
          resolve(w > 0 && h > 0 ? w / h : null);
        },
        () => {
          asked.delete(src);
          resolve(null);
        },
      );
    });
    asked.set(src, p);
  }
  return p;
}

/** Every link measured, or as many as land within `ms`: the caller never waits long on a slow picture. */
export function measureAspects(srcs: (string | null | undefined)[], ms = 1500): Promise<void> {
  const all = Promise.all(srcs.map((s) => measureAspect(s))).then(() => undefined);
  return Promise.race([all, new Promise<void>((resolve) => setTimeout(resolve, ms))]);
}

/** Width over height for a frame to draw at: `fallback` until the picture has been measured. */
export function useMediaAspect(src: string | null | undefined, fallback: number): number {
  const [, bump] = useState(0);
  useEffect(() => {
    if (knownAspect(src)) return;
    let live = true;
    void measureAspect(src).then((a) => live && a && bump((n) => n + 1));
    return () => {
      live = false;
    };
  }, [src]);
  return knownAspect(src) ?? fallback;
}
