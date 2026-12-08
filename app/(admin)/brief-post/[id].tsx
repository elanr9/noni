import { useCallback, useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { BriefPostScreen } from '../../../components/admin/v2/posts/BriefPostScreen';
import { useV2Refresh } from '../../../components/admin/v2/posts/useV2Refresh';
import { toast } from '../../../components/v2/Toast';
import { useAuth } from '../../../lib/auth';
import { FORMAT_PICKS, isFormatLink } from '../../../lib/inspiration';
import { loadMyListings, pickListing, saveListingFormats } from '../../../lib/marketplace-api';
import { useV2Data } from '../../../lib/v2-posts';

/** A post made from a brief. Loads the company's posts itself, so a cold open from a link or push works. */
export default function BriefPostRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { profile } = useAuth();
  const companyId = profile?.active_company_id ?? null;
  const { refreshing, onRefresh, retry } = useV2Refresh(profile?.active_company_id);
  // The campaign's winning formats, to pin this post among them or take it off.
  const assignmentId = useV2Data((s) => s.posts.find((x) => x.id === id)?.assignmentId ?? null);
  const [listing, setListing] = useState<{ id: string; formats: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!companyId) return;
    let live = true;
    void loadMyListings(companyId)
      .then((rows) => {
        // The campaign that is open, else the newest: the one creators are on.
        const l = pickListing(rows);
        if (live && l && Array.isArray(l.post_formats)) setListing({ id: l.id, formats: l.post_formats });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [companyId]);
  const on = !!assignmentId && !!listing?.formats.includes(assignmentId);
  const toggle = useCallback(async () => {
    if (!listing || !assignmentId || busy) return;
    const rest = listing.formats.filter((f) => !!f && f !== assignmentId);
    // Added posts lead. Past the last place the oldest post pick gives way, never a reference video.
    const links = rest.filter(isFormatLink);
    const posts = rest.filter((f) => !isFormatLink(f));
    const next = on ? rest : [...[assignmentId, ...posts].slice(0, Math.max(1, FORMAT_PICKS - links.length)), ...links].slice(0, FORMAT_PICKS);
    setBusy(true);
    try {
      const saved = await saveListingFormats(listing.id, next);
      setListing({ id: listing.id, formats: saved });
      toast.success(on ? 'Removed from winning formats' : 'Added to winning formats');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'That did not save. Try again.');
    } finally {
      setBusy(false);
    }
  }, [listing, assignmentId, busy, on]);
  return (
    <BriefPostScreen
      id={id ?? ''}
      refreshing={refreshing}
      onRefresh={onRefresh}
      onRetry={retry}
      format={listing ? { on, busy, onToggle: () => void toggle() } : null}
      onCreator={(creatorId) => router.push({ pathname: '/(admin)/creator/[id]', params: { id: creatorId } })}
    />
  );
}
