import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { CreatorMarketScreen, type MarketTab } from '../../../components/marketplace/CreatorMarketScreen';
import { toast } from '../../../components/v2/Toast';
import { useAuth } from '../../../lib/auth';
import { useCompany } from '../../../lib/company-context';
import type { CreatorCampaign, CreatorResume, FeedListing } from '../../../lib/marketplace';
import { useBlocks } from '../../../lib/moderation';
import { loadLegalStatus } from '../../../lib/legal';
import { leaveCampaign, loadFeed, loadMyCampaigns, loadMyResume, loadThreadUnread } from '../../../lib/marketplace-api';

/** Campaigns tab (creator): Explore open campaigns, run every one you are in from My campaigns. */
export default function CreatorMarket() {
  const router = useRouter();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const { profile, refreshProfile, refreshCompanies } = useAuth();
  const { switchToSide, refreshSummary, setCreatorFilter } = useCompany();
  const meId = profile?.id;
  const [listings, setListings] = useState<FeedListing[] | null>(null);
  const [resume, setResume] = useState<CreatorResume | null>(null);
  const [campaigns, setCampaigns] = useState<CreatorCampaign[] | null>(null);
  const [messageUnread, setMessageUnread] = useState<Record<string, number>>({});
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Unknown counts as on file: the server has the last word when they apply.
  const [legalReady, setLegalReady] = useState(true);

  const load = useCallback(async () => {
    if (!meId) return;
    try {
      const [feed, mine, list] = await Promise.all([loadFeed(), loadMyResume(meId), loadMyCampaigns()]);
      setListings(feed);
      setResume(mine);
      setCampaigns(list);
      setFailed(false);
      void loadLegalStatus()
        .then((status) => setLegalReady(status.ready))
        .catch(() => undefined);
      void loadThreadUnread(list.filter((c) => c.kind === 'applied' || c.kind === 'invited' || c.kind === 'offered').map((c) => c.application_id))
        .then(setMessageUnread)
        .catch(() => undefined);
    } catch {
      setFailed(true);
    } finally {
      setRefreshing(false);
    }
  }, [meId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const blockedCompanies = useBlocks((b) => b.companies);
  // A blocked company's campaigns leave Explore; one the creator is already in stays.
  const shownListings = useMemo(() => (listings && blockedCompanies.size > 0 ? listings.filter((l) => l.is_member || !blockedCompanies.has(l.company_id)) : listings), [listings, blockedCompanies]);

  const initialTab: MarketTab | undefined = tab === 'mine' ? 'mine' : undefined;

  return (
    <CreatorMarketScreen
      key={initialTab ?? 'explore'}
      listings={shownListings}
      resume={resume}
      campaigns={campaigns}
      messageUnread={messageUnread}
      failed={failed}
      refreshing={refreshing}
      initialTab={initialTab}
      userId={meId}
      onRefresh={() => {
        setRefreshing(true);
        void load();
      }}
      onOpen={(l) => router.push({ pathname: '/(creator)/market/[id]', params: { id: l.id } })}
      onOpenCampaign={async (c) => {
        if (c.kind !== 'active') {
          if (c.listing_id) router.push({ pathname: '/(creator)/market/[id]', params: { id: c.listing_id } });
          return;
        }
        try {
          // Every campaign already shows on Home; opening one narrows Home to it.
          setCreatorFilter(c.company_id);
          await switchToSide(c.company_id, 'creator');
          router.navigate('/(creator)/(tabs)');
        } catch {
          toast.error('Could not open that campaign');
        }
      }}
      onLeave={async (c) => {
        await leaveCampaign(c.company_id);
        await Promise.all([refreshProfile(), refreshCompanies(), refreshSummary()]);
        toast.success(`Left ${c.company_name}`);
        await load();
      }}
      onEditProfile={() => router.push('/(creator)/market/profile')}
      legalReady={legalReady}
      onLegal={() => router.push('/(creator)/legal')}
    />
  );
}
