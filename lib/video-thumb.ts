/**
 * A cover for a pasted video link, asked for when it is shown and never kept.
 * YouTube builds one from the video id, TikTok answers its public oEmbed, and
 * Instagram serves a post's picture at the post's own address.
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

const INSTAGRAM_POST = /instagram\.com\/(?!share\/)(?:[A-Za-z0-9._]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,40})/i;
/** Share links: they name no post themselves, the platform redirects them to one. */
const REDIRECTS = /instagram\.com\/share\/|(?:vm|vt)\.tiktok\.com\/|tiktok\.com\/t\//i;
const TIKTOK_VIDEO = /tiktok\.com\/@([A-Za-z0-9._]{1,40})\/(?:video|photo)\/(\d{5,25})/i;
const TIKTOK_SHORT = /(?:(?:vm|vt)\.tiktok\.com\/|tiktok\.com\/t\/)([A-Za-z0-9]{5,20})/i;

export function instagramCode(url: string): string | null {
  return INSTAGRAM_POST.exec(url)?.[1] ?? null;
}

/**
 * The video a pasted text points at, as one clean link (no share tracking), or
 * null when it is not a post: a profile, a search, some other site. A share
 * sheet often copies words around the link, so the link is found inside them.
 */
export function cleanVideoLink(raw: string): string | null {
  const found = /https?:\/\/\S+/i.exec(raw.trim())?.[0] ?? (/^[\w.-]+\.[a-z]{2,}\/\S+/i.test(raw.trim()) ? `https://${raw.trim()}` : null);
  if (!found) return null;
  const ig = instagramCode(found);
  if (ig) return `https://www.instagram.com/${/\/p\//i.test(found) ? 'p' : 'reel'}/${ig}/`;
  const tt = TIKTOK_VIDEO.exec(found);
  if (tt) return `https://www.tiktok.com/@${tt[1]}/video/${tt[2]}`;
  const short = TIKTOK_SHORT.exec(found);
  if (short || /instagram\.com\/share\/(?:p|reel)\//i.test(found)) return found.split('?')[0];
  const yt = youtubeId(found);
  if (yt && videoPlatform(found) === 'youtube') return /\/shorts\//i.test(found) ? `https://www.youtube.com/shorts/${yt}` : `https://www.youtube.com/watch?v=${yt}`;
  return null;
}

const resolved = new Map<string, Promise<string | null>>();

/**
 * The same as cleanVideoLink, for any link a share sheet gives: a share link
 * (instagram.com/share/..., vm.tiktok.com/...) is followed to the post it
 * stands for first, so what is saved and opened is the post itself.
 */
export function resolveVideoLink(raw: string): Promise<string | null> {
  const found = /https?:\/\/\S+/i.exec(raw.trim())?.[0];
  if (!found || !REDIRECTS.test(found)) return Promise.resolve(cleanVideoLink(raw));
  const hit = resolved.get(found);
  if (hit) return hit;
  const run = (async () => {
    try {
      const res = await fetch(found, { method: 'GET', redirect: 'follow' });
      const direct = res.url && !REDIRECTS.test(res.url) ? cleanVideoLink(res.url) : null;
      if (direct) return direct;
    } catch {
      // Falls through to the link as it was given.
    }
    return cleanVideoLink(found);
  })();
  resolved.set(found, run);
  return run;
}

const PAGE_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

/** The cover a TikTok video's page names for it, or null. */
async function tiktokPageCover(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': PAGE_UA, Accept: 'text/html' } });
    if (!res.ok) return null;
    const html = await res.text();
    const found = /"(?:originCover|cover)":"(https:[^"]+)"/.exec(html)?.[1];
    return found ? found.replace(/\\u002F/gi, '/').replace(/\\u0026/gi, '&') : null;
  } catch {
    return null;
  }
}

const cache = new Map<string, Promise<string | null>>();

export function videoThumb(link: string): Promise<string | null> {
  let url = link;
  const hit = cache.get(url);
  if (hit) return hit;
  const run = (async () => {
    url = (await resolveVideoLink(url)) ?? url;
    const p = videoPlatform(url);
    if (p === 'youtube') {
      const id = youtubeId(url);
      return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
    }
    if (p === 'instagram') {
      const code = instagramCode(url);
      return code ? `https://www.instagram.com/p/${code}/media/?size=l` : null;
    }
    if (p !== 'tiktok') return null;
    try {
      const res = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`);
      const j = res.ok ? ((await res.json()) as { thumbnail_url?: string }) : null;
      if (j?.thumbnail_url) return j.thumbnail_url;
    } catch {
      // Falls through to the video's own page.
    }
    // TikTok's oEmbed stopped carrying a cover (2026-12): the video's page still names it.
    return await tiktokPageCover(url);
  })();
  cache.set(link, run);
  return run;
}

/** 18400 to 18.4K. */
export function shortCount(n: number | null | undefined): string | null {
  if (n == null || n <= 0) return null;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, '')}K`;
  return String(n);
}
