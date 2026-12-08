import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useRouter } from 'expo-router';

import { ListingEditor } from '../../../components/marketplace/ListingEditor';
import { Empty, Screen } from '../../../components/v2';
import { toast } from '../../../components/v2/Toast';
import { useAuth } from '../../../lib/auth';
import type { Listing } from '../../../lib/marketplace';
import { loadTermsStatus, previewTerms, remindUpdates, requestTermsChange, type TermsStatus } from '../../../lib/agreement-updates';
import { winningPosts } from '../../../lib/inspiration';
import { useV2Data } from '../../../lib/v2-posts';
import { loadOrMakeListing, saveListing, saveListingFormats } from '../../../lib/marketplace-api';
import { color } from '../../../theme/v2';

/** The company's campaign and the agreement creators sign to apply. */
export default function AdminMarketListing() {
  const router = useRouter();
  const { profile, activeCompany } = useAuth();
  const companyId = profile?.active_company_id;
  const [listing, setListing] = useState<Listing | null | undefined>(undefined);
  // Where the newest change of terms stands with the creators who have to sign it.
  const [status, setStatus] = useState<TermsStatus | null>(null);
  // The campaign's top performing videos, each once, where it did best: what a post of the day can be pinned to. Left alone, creators get them in order.
  const posts = useV2Data((s) => s.posts);
  const winners = useMemo(() => winningPosts(posts.filter((p) => p.companyId === companyId || !p.companyId), 12), [posts, companyId]);

  useEffect(() => {
    if (!companyId) return;
    let off = false;
    // A company with no campaign gets one written from what it told Noni.
    void loadOrMakeListing(companyId)
      .then((row) => {
        if (off) return;
        setListing(row);
        void loadTermsStatus(row.id).then((st) => {
          if (!off) setStatus(st);
        });
      })
      .catch(() => {
        if (!off) setListing(null);
      });
    return () => {
      off = true;
    };
  }, [companyId]);

  if (listing === undefined) {
    return (
      <Screen back title="Your campaign">
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={color.grey4} />
        </View>
      </Screen>
    );
  }

  if (listing === null) {
    return (
      <Screen back title="Your campaign">
        <View style={{ padding: 20 }}>
          <Empty>Could not load your campaign.</Empty>
        </View>
      </Screen>
    );
  }

  return (
    <ListingEditor
      key={listing.id}
      listing={listing}
      companyName={activeCompany?.name ?? listing.title}
      logoPath={activeCompany?.logoPath ?? null}
      onBack={() => router.back()}
      status={status}
      onPreview={(patch) => previewTerms(listing.id, patch as Record<string, unknown>)}
      onRemind={remindUpdates}
      onAsk={async (body) => {
        await requestTermsChange(body);
        toast.success('Sent to Noni');
      }}
      winners={winners}
      onFormats={(formats) => saveListingFormats(listing.id, formats).then(() => undefined)}
      onSave={async (patch) => {
        const saved = await saveListing(listing.id, patch);
        setListing(saved);
        toast.success(patch.terms_start ? 'New agreement sent' : saved.status === 'open' ? 'Campaign is open' : 'Saved');
        router.back();
      }}
    />
  );
}
