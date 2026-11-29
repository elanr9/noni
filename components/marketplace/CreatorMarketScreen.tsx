// Creator Campaigns tab: Explore (every open campaign as one dense list,
// what waits on the creator pinned on top) and My campaigns (Active, Applied,
// Past) so one creator can run several companies from one place. Data comes
// in as props so the dev preview can feed it.
import { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  campaignTodo,
  exploreFeed,
  feedNiches,
  groupCampaigns,
  isFreshListing,
  missingToApply,
  nicheLabel,
  pastLabel,
  payRangeLabel,
  standing,
  type CampaignKind,
  type CreatorCampaign,
  type CreatorResume,
  type ExploreFilter,
  type FeedListing,
} from '../../lib/marketplace';
import { money } from '../../lib/v2-format';
import { color, radius, space, text, type Tone } from '../../theme/v2';
import { Button, Card, Chip, Chips, Icon, Press, RootTitle, type IconName, Seg, Sheet, Skeleton, SwipeBlock, SwipeTabs, UnderlineTabs, useTabBarInset } from '../v2';
import { CampaignRow, RowList, RowListSkeleton } from './creator/CampaignRow';
import { LogoTile } from './creator/LogoTile';
import { markOpened, useOpenedCampaigns } from './creator/opened';

export type MarketTab = 'explore' | 'mine';
type MineKey = 'active' | 'applied' | 'past';

export interface CreatorMarketScreenProps {
  listings: FeedListing[] | null;
  resume: CreatorResume | null;
  campaigns: CreatorCampaign[] | null;
  /** Unread messages from companies, by application id: those campaigns carry a dot. */
  messageUnread?: Record<string, number>;
  failed?: boolean;
  refreshing?: boolean;
  initialTab?: MarketTab;
  /** Start on one of My campaigns' groups (dev preview). */
  initialMine?: MineKey;
  /** Whose opened campaigns to remember on this device; without it they last until the app closes. */
  userId?: string | null;
  onRefresh?: () => void;
  onOpen: (listing: FeedListing) => void;
  /** Active: switch to the company and go Home. Applied or past: show the listing. */
  onOpenCampaign: (campaign: CreatorCampaign) => void;
  /** Rejects with a message to show. */
  onLeave: (campaign: CreatorCampaign) => Promise<void>;
  onEditProfile: () => void;
  /** Legal details are on file; unknown counts as on file. */
  legalReady?: boolean;
  onLegal?: () => void;
}

const KIND_CHIP: Record<Exclude<CampaignKind, 'active' | 'past'>, { label: string; tone: Tone }> = {
  invited: { label: 'Invited you', tone: 'purple' },
  offered: { label: 'Sign to start', tone: 'green' },
  applied: { label: 'Applied', tone: 'amber' },
};

/** A few spots left is worth a chip; plenty is not. */
function spotsBoost(l: FeedListing): { label: string; tone: Tone } | null {
  if (l.spots === null || l.spots_left === null) return null;
  if (l.spots_left === 0) return { label: 'Full', tone: 'grey' };
  return l.spots_left <= 10 ? { label: `${l.spots_left} left`, tone: 'green' } : null;
}

export function CreatorMarketScreen({
  listings,
  resume,
  campaigns,
  messageUnread,
  failed,
  refreshing = false,
  initialTab,
  initialMine,
  userId,
  onRefresh,
  onOpen,
  onOpenCampaign,
  onLeave,
  onEditProfile,
  legalReady = true,
  onLegal,
}: CreatorMarketScreenProps) {
  const insets = useSafeAreaInsets();
  const barInset = useTabBarInset();
  const groups = useMemo(() => groupCampaigns(campaigns ?? []), [campaigns]);
  const [tab, setTab] = useState<MarketTab>(initialTab ?? 'explore');
  const [filter, setFilter] = useState<ExploreFilter>('all');
  const [mine, setMine] = useState<MineKey>(initialMine ?? 'active');
  const [menu, setMenu] = useState<CreatorCampaign | null>(null);
  const seen = useOpenedCampaigns(userId);

  // Chips: All, For you, then every niche that has an open campaign right now.
  const niches = useMemo(() => feedNiches(listings ?? []), [listings]);
  const chips = useMemo(() => [{ key: 'all', label: 'All' }, { key: 'for_you', label: 'For you' }, ...niches.map((n) => ({ key: n, label: nicheLabel(n) }))], [niches]);
  const active = chips.some((c) => c.key === filter) ? filter : 'all';
  const { pinned, list } = useMemo(() => exploreFeed(listings ?? [], active), [listings, active]);
  // The company's colour for rows that only know the company (My campaigns).
  const brandOf = useMemo(() => new Map((listings ?? []).map((l) => [l.company_id, l.brand_color] as const)), [listings]);

  // What stands between this creator and Apply, one thing at a time.
  const todo: { label: string; icon: IconName; onPress: () => void } | null =
    missingToApply(resume).length > 0
      ? { label: 'Finish your profile', icon: 'edit', onPress: onEditProfile }
      : !legalReady && onLegal
        ? { label: 'Add legal details', icon: 'badge', onPress: onLegal }
        : null;
  const mineCount = groups.active.length + groups.applied.length;
  const open = (l: FeedListing) => {
    void markOpened(userId, l.id);
    onOpen(l);
  };

  const exploreRow = (l: FeedListing, i: number) => (
    <CampaignRow
      key={l.id}
      index={i}
      name={l.company_name}
      logoPath={l.logo_path}
      brandColor={l.brand_color}
      companyId={l.company_id}
      line={payRangeLabel(l)}
      state={standing(l)}
      boost={l.application_status === null ? spotsBoost(l) : null}
      fresh={seen !== null && isFreshListing(l, seen)}
      onPress={() => open(l)}
      accessibilityLabel={`${l.company_name}, ${payRangeLabel(l)}${standing(l) ? `, ${standing(l)?.label}` : ''}`}
    />
  );

  return (
    <View style={{ flex: 1, backgroundColor: color.bg, paddingTop: insets.top }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: barInset }}
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={color.grey4} /> : undefined}
      >
        <RootTitle title="Campaigns" />

        <UnderlineTabs
          items={[
            { key: 'explore', label: 'Explore' },
            { key: 'mine', label: 'My campaigns', count: mineCount || undefined },
          ]}
          value={tab}
          onChange={setTab}
          style={{ marginBottom: 14 }}
        />

        <SwipeTabs keys={['explore', 'mine'] as const} value={tab} onChange={setTab}>
        {tab === 'explore' ? (
          <>
            {listings === null ? (
              failed ? (
                <LoadFailed onRetry={onRefresh} />
              ) : (
                <>
                  <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14, paddingTop: 2 }}>
                    {[52, 84, 96, 72].map((w, i) => (
                      <Skeleton key={i} h={36} w={w} r={radius.pill} style={{ marginBottom: 0 }} />
                    ))}
                  </View>
                  <RowListSkeleton rows={7} />
                </>
              )
            ) : (
              <>
                <SwipeBlock style={{ marginBottom: 10 }}>
                  <Chips options={chips.map((c) => c.label)} value={chips.find((c) => c.key === active)?.label ?? 'All'} onChange={(label) => setFilter(chips.find((c) => c.label === label)?.key ?? 'all')} />
                </SwipeBlock>

                {todo ? (
                  <Press
                    onPress={todo.onPress}
                    accessibilityRole="button"
                    accessibilityLabel={todo.label}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingLeft: 14, paddingRight: 8, borderRadius: radius.option, backgroundColor: color.amberTint, marginBottom: space.cardGap }}
                  >
                    <Icon name={todo.icon} size={18} color={color.amber} />
                    <Text numberOfLines={1} style={{ flex: 1, fontSize: 15, fontWeight: '700', color: color.amber }}>{todo.label}</Text>
                    <Icon name="chevron_right" size={22} color={color.amber} />
                  </Press>
                ) : null}

                {pinned.length > 0 ? <RowList>{pinned.map(exploreRow)}</RowList> : null}

                {list.length > 0 ? (
                  <RowList key={active}>{list.map(exploreRow)}</RowList>
                ) : (
                  <Nothing title={active === 'all' ? 'No open campaigns' : 'Nothing here yet'} action={active === 'all' ? undefined : { label: 'Show all', onPress: () => setFilter('all') }} />
                )}
              </>
            )}
          </>
        ) : (
          <>
            <Seg
              options={[
                { key: 'active', label: 'Active', count: groups.active.length, tone: 'green' },
                { key: 'applied', label: 'Applied', count: groups.applied.length, tone: 'amber' },
                { key: 'past', label: 'Past', count: groups.past.length },
              ]}
              value={mine}
              onChange={setMine}
              style={{ marginBottom: 14 }}
            />

            {campaigns === null ? (
              failed ? (
                <LoadFailed onRetry={onRefresh} />
              ) : mine === 'active' ? (
                <>
                  <Skeleton h={148} />
                  <Skeleton h={148} />
                </>
              ) : (
                <RowListSkeleton rows={3} />
              )
            ) : groups[mine].length === 0 ? (
              <Nothing
                title={mine === 'active' ? 'No active campaigns' : mine === 'applied' ? 'No applications' : 'No past campaigns'}
                action={mine !== 'past' ? { label: 'Explore', onPress: () => setTab('explore') } : undefined}
              />
            ) : mine === 'active' ? (
              groups.active.map((c, i) => (
                <ActiveCard key={c.company_id} c={c} index={i} brandColor={brandOf.get(c.company_id)} onPress={() => onOpenCampaign(c)} onMore={() => setMenu(c)} />
              ))
            ) : (
              <RowList key={mine}>
                {groups[mine].map((c, i) => {
                  const unread = !!c.application_id && (messageUnread?.[c.application_id] ?? 0) > 0;
                  const chip = c.kind === 'invited' || c.kind === 'offered' || c.kind === 'applied' ? KIND_CHIP[c.kind] : { label: pastLabel(c.application_status), tone: 'grey' as const };
                  const quote = c.kind === 'invited' && c.invite_message ? `“${c.invite_message}”` : null;
                  const earned = c.kind === 'past' && (c.earned_total_cents > 0 || c.posted > 0) ? `${money(c.earned_total_cents)} earned · ${c.posted} posted` : null;
                  return (
                    <CampaignRow
                      key={`${c.kind}-${c.company_id}-${c.application_id ?? ''}`}
                      index={i}
                      name={c.company_name}
                      logoPath={c.logo_path}
                      brandColor={brandOf.get(c.company_id)}
                      companyId={c.company_id}
                      line={quote ?? earned ?? (c.title && c.title !== c.company_name ? c.title : null)}
                      lineInk={quote !== null}
                      state={chip}
                      unread={unread}
                      onPress={c.listing_id ? () => onOpenCampaign(c) : undefined}
                      accessibilityLabel={`${c.company_name}, ${chip.label}${unread ? ', unread messages' : ''}`}
                    />
                  );
                })}
              </RowList>
            )}
          </>
        )}
        </SwipeTabs>
      </ScrollView>

      <LeaveSheet campaign={menu} onClose={() => setMenu(null)} onOpen={(c) => (setMenu(null), onOpenCampaign(c))} onLeave={onLeave} />
    </View>
  );
}

/** An empty list: one short title and, when there is somewhere to go, one button. */
function Nothing({ title, action }: { title: string; action?: { label: string; onPress: () => void } }) {
  return (
    <Animated.View entering={FadeIn.duration(200)} style={{ alignItems: 'center', paddingTop: 40, gap: 16 }}>
      <Text style={[text.card, { textAlign: 'center' }]}>{title}</Text>
      {action ? <Button pill label={action.label} onPress={action.onPress} /> : null}
    </Animated.View>
  );
}

function LoadFailed({ onRetry }: { onRetry?: () => void }) {
  return (
    <View style={{ alignItems: 'center', paddingTop: 40, gap: 16 }}>
      <Text style={[text.card, { textAlign: 'center' }]}>Could not load</Text>
      {onRetry ? <Button pill icon="refresh" label="Try again" onPress={onRetry} /> : null}
    </View>
  );
}

function ActiveCard({ c, index, brandColor, onPress, onMore }: { c: CreatorCampaign; index: number; brandColor?: string | null; onPress: () => void; onMore: () => void }) {
  const todo = campaignTodo(c);
  return (
    <Animated.View entering={FadeIn.delay(index * 40).duration(220)}>
      <Card onPress={onPress} accessibilityLabel={`Open ${c.company_name}`} pad={14}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingRight: 36 }}>
          <LogoTile name={c.company_name} logoPath={c.logo_path} brandColor={brandColor} companyId={c.company_id} size={48} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={text.row}>{c.company_name}</Text>
            {c.title && c.title !== c.company_name ? <Text numberOfLines={1} style={[text.meta, { fontSize: 14 }]}>{c.title}</Text> : null}
          </View>
        </View>

        <View style={{ flexDirection: 'row', marginTop: 14 }}>
          <Stat value={money(c.earned_month_cents)} label="this month" green />
          <Stat value={String(c.posted)} label="posted" />
          <Stat value={String(c.in_review)} label="in review" />
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
          {todo.length > 0 ? todo.map((t) => <Chip key={t.label} small label={t.label} tone={t.tone} />) : <Chip small label="Caught up" tone="grey" />}
        </View>
      </Card>
      <Press
        accessibilityRole="button"
        accessibilityLabel={`More for ${c.company_name}`}
        onPress={onMore}
        hitSlop={8}
        style={{ position: 'absolute', top: 20, right: 8, width: 36, height: 36, borderRadius: 999, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name="more_horiz" size={22} color={color.grey4} />
      </Press>
    </Animated.View>
  );
}

function Stat({ value, label, green }: { value: string; label: string; green?: boolean }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: 20, lineHeight: 24, fontWeight: '700', letterSpacing: -0.2, color: green ? color.green : color.ink, fontVariant: ['tabular-nums'] }}>{value}</Text>
      <Text numberOfLines={1} style={[text.meta, { fontSize: 12, lineHeight: 16 }]}>{label}</Text>
    </View>
  );
}

function LeaveSheet({
  campaign,
  onClose,
  onOpen,
  onLeave,
}: {
  campaign: CreatorCampaign | null;
  onClose: () => void;
  onOpen: (c: CreatorCampaign) => void;
  onLeave: (c: CreatorCampaign) => Promise<void>;
}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setConfirm(false);
    setError(null);
    onClose();
  };
  return (
    <Sheet open={campaign !== null} onClose={close} title={campaign?.company_name}>
      {campaign ? (
        <View style={{ gap: 10 }}>
          {!campaign.is_active ? <Button label="Open" onPress={() => (setConfirm(false), onOpen(campaign))} /> : null}
          <Button
            label={busy ? 'Leaving' : confirm ? 'Tap again to leave' : 'Leave campaign'}
            variant={confirm ? 'amber' : 'quiet'}
            disabled={busy}
            onPress={async () => {
              if (!confirm) {
                setConfirm(true);
                return;
              }
              setBusy(true);
              setError(null);
              try {
                await onLeave(campaign);
                close();
              } catch (e) {
                setError(e instanceof Error ? e.message : 'Could not leave');
              } finally {
                setBusy(false);
              }
            }}
          />
          {error ? <Text style={[text.meta, { color: color.amber, textAlign: 'center' }]}>{error}</Text> : null}
        </View>
      ) : null}
    </Sheet>
  );
}
