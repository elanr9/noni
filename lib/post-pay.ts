// What one post pays, by post type, for the company in hand: the numbers a creator signed, or the campaign's own
// until an agreement is on file (and for a manager, who has none). A slideshow is the static post; every other
// type is a video. This is the pay once the post reaches the campaign's minimum views.
import { useEffect, useState } from 'react';

import { useAuth } from './auth';
import type { BriefType } from './brief-library';
import { supabase } from './supabase';

export type PostPay = { video: number; static: number };

const cache = new Map<string, PostPay>();

const cents = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : null);

/** Cents for one post of a type, or null when the pay is not known. */
export function payFor(type: BriefType, pay: PostPay | null | undefined): number | null {
  if (!pay) return null;
  return (type === 'Slideshow' ? pay.static : pay.video) || null;
}

/** "$10", or "$7.50" when it is not a whole dollar. */
export function payLabel(c: number): string {
  return c % 100 === 0 ? `$${c / 100}` : `$${(c / 100).toFixed(2)}`;
}

async function load(companyId: string, meId: string): Promise<PostPay | null> {
  const today = new Date().toISOString().slice(0, 10);
  const [signed, listing] = await Promise.all([
    supabase.from('signed_agreements').select('pay_terms, signed_at, pay_from').eq('creator_id', meId).eq('company_id', companyId).or('ended_at.is.null,ended_reason.eq.replaced').order('signed_at', { ascending: true }),
    supabase.from('marketplace_listings').select('video_post_cents, static_post_cents').eq('company_id', companyId).order('updated_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  let video = cents(listing.data?.video_post_cents);
  let still = cents(listing.data?.static_post_cents);
  // The newest agreement already in force wins over the campaign's numbers.
  for (const s of (signed.data ?? []) as { pay_terms: unknown; pay_from?: string | null }[]) {
    if (s.pay_from && s.pay_from > today) continue;
    const t = s.pay_terms as { video_post_cents?: unknown; static_post_cents?: unknown } | null;
    if (!t) continue;
    video = cents(t.video_post_cents) ?? video;
    still = cents(t.static_post_cents) ?? still;
  }
  return video || still ? { video: video ?? 0, static: still ?? 0 } : null;
}

export function usePostPay(): PostPay | null {
  const { profile } = useAuth();
  const companyId = profile?.active_company_id ?? null;
  const meId = profile?.id ?? null;
  const key = companyId && meId ? `${companyId}:${meId}` : null;
  const [got, setGot] = useState<{ key: string; pay: PostPay } | null>(null);
  useEffect(() => {
    if (!key || !companyId || !meId) return;
    let live = true;
    void load(companyId, meId)
      .then((pay) => {
        if (!pay) return;
        cache.set(key, pay);
        if (live) setGot({ key, pay });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [key, companyId, meId]);
  if (!key) return null;
  return got?.key === key ? got.pay : (cache.get(key) ?? null);
}
