/**
 * A thumbnail for a pasted video link. YouTube builds one from the video id;
 * TikTok answers its public oEmbed; Instagram has none without a token, so
 * the slot shows the brand tile instead.
 */
export type VideoPlatform = 'tiktok' | 'instagram' | 'youtube' | 'other';

export function videoPlatform(url: string): VideoPlatform {
  const u = url.toLowerCase();
  if (u.includes('tiktok.com')) return 'tiktok';
  if (u.includes('instagram.com')) return 'instagram';
  if (u.includes('youtube.com') || u.includes('youtu.be')) return 'youtube';
  return 'other';
}

export function youtubeId(url: string): string | null {
  const m = url.match(/(?:youtu\.be\/|v=|\/shorts\/|\/embed\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

export const isVideoLink = (u: string) => /^https?:\/\/\S+\.\S+/i.test(u.trim());

const cache = new Map<string, Promise<string | null>>();

export function videoThumb(url: string): Promise<string | null> {
  const hit = cache.get(url);
  if (hit) return hit;
  const run = (async () => {
    const p = videoPlatform(url);
    if (p === 'youtube') {
      const id = youtubeId(url);
      return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
    }
    if (p !== 'tiktok') return null;
    try {
      const res = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`);
      if (!res.ok) return null;
      const j = (await res.json()) as { thumbnail_url?: string };
      return j.thumbnail_url ?? null;
    } catch {
      return null;
    }
  })();
  cache.set(url, run);
  return run;
}

/** 18400 to 18.4K. */
export function shortCount(n: number | null | undefined): string | null {
  if (n == null || n <= 0) return null;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, '')}K`;
  return String(n);
}
