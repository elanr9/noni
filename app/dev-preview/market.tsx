// Dev only: the marketplace screens with sample data. ?view= picks one:
// creator (default), listing, offered, sign, invite, applied, profile, admin, applicants, editor.
// ?sheet=creator|filters|invite|thread opens a sheet on the admin and applied views;
// ?sheet=brief opens the example posts on a campaign page, ?sheet=apply the apply question; ?sheet=explore opens the creator's Explore filter.
//
// Creator list states: creator, incomplete, loading, failed, none (no campaigns),
// mine (&seg=active|applied|past), mine-loading, mine-none.
// Campaign page states: listing (&id=l1..l12 picks the campaign, &profile=missing,
// &read=1 is the page as opened from View company (nothing to act on), &posts=0 hides top posts, &legal=missing asks for legal details before Apply, &accept=1 accepts on Apply), member, declined, closed, full, legal (legal details
// missing at signing), plus offered, sign, invite, applied from above.
import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { AdminMarketScreen, type MarketScope } from '../../components/marketplace/AdminMarketScreen';
import { CreatorSheet, FiltersSheet, InviteSheet } from '../../components/marketplace/AdminSheets';
import { CreatorMarketScreen } from '../../components/marketplace/CreatorMarketScreen';
import { winningPosts } from '../../lib/inspiration';
import { sampleTeam } from '../../lib/v2-preview-data';
import { ListingEditor, type EditorPart } from '../../components/marketplace/ListingEditor';
import { ListingScreen } from '../../components/marketplace/ListingScreen';
import { ThreadSheet } from '../../components/marketplace/MessageThread';
import { ResumeEditor, type Tab } from '../../components/marketplace/ResumeEditor';
import { NO_FILTERS, matchesFilters, sortCreators, type CreatorFilters, type CreatorSort, type MarketCreator } from '../../lib/marketplace';
import { PREVIEW_CAMPAIGNS, PREVIEW_CREATORS, PREVIEW_BRIEFS, PREVIEW_FEED, PREVIEW_LISTING, PREVIEW_MEMBER, PREVIEW_OFFER_CONTRACT, PREVIEW_RESUME, PREVIEW_TOP_POSTS, previewThread, previewTopPostThumb } from '../../lib/marketplace-preview';

export default function Preview() {
  const router = useRouter();
  const { view = 'creator', sheet, tab, id, profile, posts, seg, legal, accept, read, leaving: leavingParam } = useLocalSearchParams<{ leaving?: string; read?: string; view?: string; sheet?: string; tab?: string; id?: string; profile?: string; posts?: string; seg?: string; legal?: string; accept?: string }>();
  const [scope, setScope] = useState<MarketScope>(view === 'applicants' ? 'applicants' : 'all');
  const [sort, setSort] = useState<CreatorSort>('match');
  const [filters, setFilters] = useState<CreatorFilters>(NO_FILTERS);
  const [search, setSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(sheet === 'filters');
  const [openCreator, setOpenCreator] = useState<MarketCreator | null>(sheet === 'creator' ? PREVIEW_CREATORS[0] : null);
  const [inviting, setInviting] = useState<MarketCreator | null>(sheet === 'invite' ? PREVIEW_CREATORS[1] : null);
  const [thread, setThread] = useState<MarketCreator | null>(sheet === 'thread' && view !== 'applied' ? PREVIEW_CREATORS[0] : null);
  const [unread, setUnread] = useState<Record<string, number>>({ a1: 1 });
  // &leaving=1: FieldVision was asked to leave.
  const [leavingOn, setLeavingOn] = useState<Record<string, string>>(leavingParam === '1' ? { 'c-fv': '2026-12-12' } : {});
  const [companySide] = useState(() => previewThread('company'));
  const [creatorSide] = useState(() => previewThread('creator'));

  const go = (v: string, params: Record<string, string> = {}) => router.push({ pathname: '/dev-preview/market', params: { view: v, ...params } });
  const goListing = (listingId: string) => go('listing', { id: listingId });

  if (['listing', 'sign', 'offered', 'invite', 'applied', 'member', 'declined', 'closed', 'full', 'legal'].includes(view)) {
    const picked = PREVIEW_FEED.find((l) => l.id === id) ?? PREVIEW_FEED[0];
    // sign, offered and legal: the company accepted, the creator's own agreement is waiting.
    const offer = { ...PREVIEW_FEED[0], application_id: 'a-offer', application_status: 'offered' as const, contract_body: PREVIEW_OFFER_CONTRACT };
    const listing =
      view === 'invite'
        ? PREVIEW_FEED[1]
        : view === 'applied'
          ? PREVIEW_FEED[2]
          : view === 'sign' || view === 'offered' || view === 'legal'
            ? offer
            : view === 'member'
              ? { ...picked, ...PREVIEW_MEMBER }
              : view === 'declined'
                ? { ...picked, application_id: 'a-no', application_status: 'declined' as const }
                : view === 'closed'
                  ? { ...picked, status: 'closed' as const }
                  : view === 'full'
                    ? { ...picked, spots: 25, spots_left: 0 }
                    : picked;
    return (
      <ListingScreen
        key={`${view}-${listing.id}`}
        listing={listing}
        resume={profile === 'missing' ? { ...PREVIEW_RESUME, birth_year: null } : PREVIEW_RESUME}
        defaultName="Maya Torres"
        initialStep={view === 'sign' || view === 'legal' ? 'sign' : 'view'}
        readOnly={read === '1'}
        legalReady={view !== 'legal' && legal !== 'missing'}
        onLegal={() => undefined}
        onBack={() => router.back()}
        onEditProfile={() => go('profile')}
        onEnterCompany={() => router.back()}
        onWithdraw={async () => undefined}
        unread={listing.application_id ? 1 : 0}
        messages={creatorSide}
        initialThread={sheet === 'thread'}
        topPosts={posts === '0' ? [] : PREVIEW_TOP_POSTS}
        topPostThumb={previewTopPostThumb}
        briefs={sheet === 'nobriefs' ? [] : PREVIEW_BRIEFS}
        initialBrief={sheet === 'brief'}
        initialApply={sheet === 'apply' || sheet === 'contract'}
        initialContract={sheet === 'contract'}
        onApply={async () => ({ status: accept ? 'offered' : 'applied', start_date: null })}
        onSign={async () => ({ status: 'accepted', start_date: new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10) })}
      />
    );
  }
  if (view === 'profile') return <ResumeEditor resume={PREVIEW_RESUME} startTab={(tab as Tab) ?? 'you'} onBack={() => router.back()} onSave={async () => undefined} />;
  if (view === 'editor') return <ListingEditor listing={{ ...PREVIEW_LISTING, post_formats: PREVIEW_LISTING.post_formats ?? [] }} winners={winningPosts(sampleTeam().posts, 12)} onFormats={async () => undefined} companyName="Inkbound AI" startPart={tab as EditorPart | undefined} onBack={() => router.back()} onSave={async () => undefined} />;

  if (view === 'admin' || view === 'applicants' || view === 'empty') {
    const pool =
      scope === 'applicants'
        ? PREVIEW_CREATORS.filter((c) => c.application_status === 'applied')
        : scope === 'invited'
          ? []
          : sortCreators(PREVIEW_CREATORS.filter((c) => matchesFilters(c, filters) && (c.full_name ?? '').toLowerCase().includes(search.toLowerCase())), sort);
    return (
      <>
        <AdminMarketScreen
          listing={view === 'empty' ? null : PREVIEW_LISTING}
          listingLoaded
          scope={scope}
          onScope={setScope}
          creators={pool}
          total={pool.length}
          applicantCount={1}
          photos={new Map()}
          search={search}
          onSearch={setSearch}
          sort={sort}
          onSort={setSort}
          filters={filters}
          onOpenFilters={() => setFiltersOpen(true)}
          ranking={false}
          onRank={() => undefined}
          onOpenCreator={setOpenCreator}
          onInvite={setInviting}
          onDecide={() => undefined}
          onEditListing={() => go('editor')}
          unread={unread}
        />
        <CreatorSheet
          creator={openCreator}
          photo={null}
          listing={PREVIEW_LISTING}
          onClose={() => setOpenCreator(null)}
          onInvite={setInviting}
          onDecide={() => undefined}
          onMessage={(c) => {
            setOpenCreator(null);
            setTimeout(() => setThread(c), 340);
          }}
          unread={!!openCreator?.application_id && (unread[openCreator.application_id] ?? 0) > 0}
        />
        <ThreadSheet
          applicationId={thread?.application_id ?? null}
          title={thread?.full_name?.trim() || 'Creator'}
          tint={PREVIEW_LISTING.brand_color}
          source={companySide}
          onRead={() => thread?.application_id && setUnread((u) => ({ ...u, [thread.application_id as string]: 0 }))}
          onClose={() => setThread(null)}
        />
        <FiltersSheet open={filtersOpen} filters={filters} onApply={setFilters} onClose={() => setFiltersOpen(false)} />
        <InviteSheet creator={inviting} listing={PREVIEW_LISTING} onClose={() => setInviting(null)} onSend={async () => undefined} />
      </>
    );
  }

  const mineView = view === 'mine' || view === 'mine-loading' || view === 'mine-none';
  return (
    <CreatorMarketScreen
      key={view}
      listings={view === 'loading' || view === 'failed' ? null : view === 'none' ? [] : PREVIEW_FEED}
      failed={view === 'failed'}
      resume={view === 'incomplete' ? { ...PREVIEW_RESUME, birth_year: null } : PREVIEW_RESUME}
      legalReady={legal !== 'missing'}
      onLegal={() => undefined}
      onRefresh={() => undefined}
      onOpen={(l) => goListing(l.id)}
      campaigns={view === 'mine-loading' || view === 'loading' || view === 'failed' ? null : view === 'mine-none' || view === 'none' ? [] : PREVIEW_CAMPAIGNS}
      messageUnread={{ 'a-glow': 1 }}
      initialTab={mineView ? 'mine' : undefined}
      initialFilterOpen={sheet === 'explore'}
      initialMine={seg === 'applied' || seg === 'past' ? seg : undefined}
      onOpenCampaign={(c) => (c.kind === 'active' ? undefined : go('applied'))}
      onViewCampaign={(c) => (c.listing_id ? go('member', { id: c.listing_id, read: '1' }) : undefined)}
      leaving={leavingOn}
      onAskLeave={async (c) => setLeavingOn((m) => ({ ...m, [c.company_id]: '2026-12-12' }))}
      onStay={async (c) => setLeavingOn(({ [c.company_id]: _gone, ...rest }) => rest)}
      onEditProfile={() => go('profile')}
    />
  );
}
