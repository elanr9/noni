// How many accounts a creator's new TikTok or Instagram follows, read off the
// account's public profile page from the phone. Nothing is signed in to and no
// paid service is asked: both pages state the number to anyone who opens them.
// Null means the page could not be read (no connection, the page changed, the
// account is not public yet); it never means zero.

export type FollowPlatform = 'tiktok' | 'instagram';

/** A creator is ready once each account follows this many in the niche (owner, 2026-12-08). */
export const FOLLOWS_NEEDED = 20;

const AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
const TIMEOUT_MS = 15_000;

/** "1,204", "12.5K" and "3M" as numbers. */
function countOf(raw: string): number | null {
  const m = /^([\d.,]+)\s*([KMB])?$/i.exec(raw.trim());
  if (!m) return null;
  const unit = m[2]?.toUpperCase();
  const n = Number(unit ? m[1].replace(/,/g, '') : m[1].replace(/[.,]/g, ''));
  if (!Number.isFinite(n)) return null;
  return Math.round(n * (unit === 'K' ? 1e3 : unit === 'M' ? 1e6 : unit === 'B' ? 1e9 : 1));
}

/** TikTok's profile page carries the account's numbers as data: the first followingCount is the profile's own. */
export function tiktokFollowing(html: string): number | null {
  const m = /"followingCount":(\d+)/.exec(html);
  return m ? Number(m[1]) : null;
}

/** Instagram's profile page describes itself as "684M Followers, 184 Following, 8,669 Posts". */
export function instagramFollowing(html: string): number | null {
  const m = /content="[^"]*?Followers,\s*([\d.,]+\s*[KMB]?)\s*Following/i.exec(html);
  return m ? countOf(m[1]) : null;
}

export async function loadFollowing(platform: FollowPlatform, handle: string): Promise<number | null> {
  const name = handle.trim().replace(/^@/, '');
  if (!/^[A-Za-z0-9._]{1,40}$/.test(name)) return null;
  const url = platform === 'tiktok' ? `https://www.tiktok.com/@${name}` : `https://www.instagram.com/${name}/`;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': AGENT, Accept: 'text/html' }, signal: stop.signal });
    if (!res.ok) return null;
    const html = await res.text();
    return platform === 'tiktok' ? tiktokFollowing(html) : instagramFollowing(html);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
