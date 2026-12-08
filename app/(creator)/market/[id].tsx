import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { ListingScreen } from '../../../components/marketplace/ListingScreen';
import { markOpened } from '../../../components/marketplace/creator/opened';
import { Button, Screen, Skeleton } from '../../../components/v2';
import { toast } from '../../../components/v2/Toast';
import { useAuth } from '../../../lib/auth';
import { loadLegal, loadLegalStatus } from '../../../lib/legal';
import type { CreatorResume, FeedListing, ListingBrief, TopPost } from '../../../lib/marketplace';
import { registerPushToken } from '../../../lib/notifications';
import { applyToListing, loadFeed, loadListingBriefs, loadMyResume, loadThreadUnread, loadTopPosts, signAgreement, withdrawApplication } from '../../../lib/marketplace-api';
import { space, text } from '../../../theme/v2';

/** One campaign: read it, then sign to apply. An invite is signed here the same way. */
export default function CreatorListing() {
  const router = useRouter();
  const { id, view } = useLocalSearchParams<{ id: string; view?: string }>();
  const { profile, switchCompany, refreshCompanies, refreshProfile } = useAuth();
  const meId = profile?.id;
  const [listing, setListing] = useState<FeedListing | null | undefined>(undefined);
  const [resume, setResume] = useState<CreatorResume | null>(null);
  const [unread, setUnread] = useState(0);
  // Legal details (asked once) come before the first signature. Unknown counts as ready: the server decides.
  const [legal, setLegal] = useState<{ ready: boolean; name: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [topPosts, setTopPosts] = useState<TopPost[]>([]);
  const [briefs, setBriefs] = useState<ListingBrief[]>([]);

  // Opening a campaign takes its "new" dot off the list, and asks once for its top posts and briefs.
  useEffect(() => {
    if (!id || !meId) return;
    void markOpened(meId, id);
    let live = true;
    void loadTopPosts(id).then((rows) => {
      if (live) setTopPosts(rows);
    });
    void loadListingBriefs(id).then((rows) => {
      if (live) setBriefs(rows);
    });
    return () => {
      live = false;
    };
  }, [id, meId]);

  const load = useCallback(async () => {
    if (!meId) return;
    try {
      const [feed, mine] = await Promise.all([loadFeed(), loadMyResume(meId)]);
      void Promise.all([loadLegalStatus(), loadLegal(meId)])
        .then(([status, details]) => setLegal({ ready: status.ready, name: details ? `${details.firstName} ${details.lastName}`.trim() : '' }))
        .catch(() => undefined);
      const found = feed.find((l) => l.id === id) ?? null;
      setListing(found);
      setResume(mine);
      setFailed(false);
      if (found?.application_id) {
        const appId = found.application_id;
        void loadThreadUnread([appId])
          .then((u) => setUnread(u[appId] ?? 0))
          .catch(() => undefined);
      }
    } catch {
      setFailed(true);
    }
  }, [meId, id]);

  // Refetch on return from the profile editor, so the Apply button unlocks.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (listing === undefined && failed) {
    return (
      <Screen back>
        <View style={{ alignItems: 'center', paddingTop: 80, gap: 16 }}>
          <Text style={[text.card, { textAlign: 'center' }]}>Could not load</Text>
          <Button
            pill
            icon="refresh"
            label="Try again"
            onPress={() => {
              setFailed(false);
              void load();
            }}
          />
        </View>
      </Screen>
    );
  }
  if (listing === undefined) {
    return (
      <Screen back>
        <View style={{ paddingHorizontal: space.screen, paddingTop: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 16 }}>
            <Skeleton h={76} w={76} r={21} style={{ marginBottom: 0 }} />
            <View style={{ flex: 1 }}>
              <Skeleton h={24} w="62%" r={10} style={{ marginBottom: 8 }} />
              <Skeleton h={14} w="90%" r={8} style={{ marginBottom: 0 }} />
            </View>
          </View>
          <Skeleton h={300} />
          <Skeleton h={170} />
        </View>
      </Screen>
    );
  }
  if (listing === null) {
    return (
      <Screen back>
        <View style={{ alignItems: 'center', paddingTop: 80, gap: 16 }}>
          <Text style={[text.card, { textAlign: 'center' }]}>Campaign closed</Text>
          <Button pill label="Back" onPress={() => router.back()} />
        </View>
      </Screen>
    );
  }

  return (
    <ListingScreen
      key={legal?.ready === false ? 'legal' : `sign:${legal?.name ?? ''}`}
      listing={listing}
      readOnly={view === '1'}
      resume={resume}
      defaultName={legal?.name || (profile?.full_name?.trim() ?? '')}
      legalReady={legal?.ready !== false}
      onLegal={() => router.push('/(creator)/legal')}
      unread={unread}
      topPosts={topPosts}
      briefs={briefs}
      onMessagesRead={() => setUnread(0)}
      onBack={() => router.back()}
      onEditProfile={() => router.push('/(creator)/market/profile')}
      onApply={async (name, signature) => {
        const result = await applyToListing(listing.id, name, signature);
        // The answer comes as a push: this is the moment to ask for them.
        if (meId) void registerPushToken(meId);
        // A campaign that says yes on the spot: the new company must be in the switcher.
        if (result.status === 'accepted') await Promise.all([refreshCompanies(), refreshProfile()]).catch(() => undefined);
        await load();
        return result;
      }}
      onSign={async (name, signature) => {
        if (!listing.application_id) throw new Error('There is nothing to sign yet');
        const result = await signAgreement(listing.application_id, name, signature);
        // Signing joins on the spot: the new company must be in the switcher.
        if (result.status === 'accepted') await Promise.all([refreshCompanies(), refreshProfile()]).catch(() => undefined);
        return result;
      }}
      onWithdraw={async () => {
        if (!listing.application_id) return;
        try {
          await withdrawApplication(listing.application_id);
          toast.show('Application withdrawn');
          await load();
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'Could not withdraw');
        }
      }}
      onEnterCompany={async () => {
        try {
          await refreshCompanies();
          if (profile?.active_company_id !== listing.company_id) await switchCompany(listing.company_id, 'creator');
          router.replace('/(creator)/(tabs)');
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'Could not open that company');
        }
      }}
    />
  );
}
