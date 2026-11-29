import { describe, expect, it } from 'vitest';

import {
  BRAND_COLORS,
  DEFAULT_TERMS,
  MESSAGE_MAX,
  NO_FILTERS,
  applicantStatLine,
  campaignTodo,
  coverColor,
  isLightColor,
  payHeadline,
  payLines,
  paySub,
  postsPerDayLabel,
  groupCampaigns,
  activeFilterCount,
  ageBandKey,
  birthYearFromAge,
  creatorFactLine,
  dayLabel,
  isFullName,
  matchesFilters,
  mergeThread,
  messageBody,
  missingToApply,
  orderFeed,
  sortCreators,
  spotsLabel,
  standing,
  campaignFacts,
  earnCurve,
  earnScale,
  exploreFeed,
  feedNiches,
  hasViewPay,
  isFreshListing,
  payAtViews,
  payRangeLabel,
  podium,
  topPayCents,
  viewsAtCap,
  unreadByApplication,
  type FeedListing,
  type MarketCreator,
} from './marketplace';
import { PREVIEW_CAMPAIGNS, PREVIEW_CREATORS, PREVIEW_FEED, PREVIEW_MESSAGES, PREVIEW_RESUME, previewThread } from './marketplace-preview';

const [maya, devon, priya, jordan] = PREVIEW_CREATORS as [MarketCreator, MarketCreator, MarketCreator, MarketCreator];

describe('creator filters', () => {
  it('passes everyone with no filters', () => {
    expect(PREVIEW_CREATORS.every((c) => matchesFilters(c, NO_FILTERS))).toBe(true);
    expect(activeFilterCount(NO_FILTERS)).toBe(0);
  });
  it('filters by niche, gender, age, views, earned and followers', () => {
    expect(matchesFilters(jordan, { ...NO_FILTERS, niches: ['education'] })).toBe(false);
    expect(matchesFilters(maya, { ...NO_FILTERS, niches: ['education'], gender: 'female', minAge: 21, maxAge: 24 })).toBe(true);
    expect(matchesFilters(priya, { ...NO_FILTERS, minAge: 21, maxAge: 24 })).toBe(false);
    expect(matchesFilters(priya, { ...NO_FILTERS, minViews: 10_000 })).toBe(false);
    expect(matchesFilters(devon, { ...NO_FILTERS, minEarnedCents: 100_000 })).toBe(false);
    expect(matchesFilters(jordan, { ...NO_FILTERS, minFollowers: 100_000, minEarnedCents: 100_000 })).toBe(true);
  });
  it('leaves out a creator with no age when an age band is set', () => {
    expect(matchesFilters({ ...maya, age: null }, { ...NO_FILTERS, minAge: 18, maxAge: 20 })).toBe(false);
  });
  it('counts each kind of filter once', () => {
    expect(activeFilterCount({ ...NO_FILTERS, niches: ['a', 'b'], minAge: 18, maxAge: 20, gender: 'male' })).toBe(3);
    expect(ageBandKey({ minAge: 25, maxAge: 34 })).toBe('25-34');
    expect(ageBandKey({ minAge: null, maxAge: null })).toBe('any');
  });
});

describe('sorting', () => {
  it('orders by the chosen number', () => {
    expect(sortCreators(PREVIEW_CREATORS, 'match')[0].creator_id).toBe(maya.creator_id);
    expect(sortCreators(PREVIEW_CREATORS, 'views')[0].creator_id).toBe(jordan.creator_id);
    expect(sortCreators(PREVIEW_CREATORS, 'earned').map((c) => c.creator_id)).toEqual(['c4', 'c1', 'c2', 'c3']);
    expect(sortCreators(PREVIEW_CREATORS, 'followers')[0].creator_id).toBe(jordan.creator_id);
  });
});

describe('signing rules', () => {
  it('needs a first and a last name', () => {
    expect(isFullName('Maya')).toBe(false);
    expect(isFullName('  Maya   Torres ')).toBe(true);
    expect(isFullName('M')).toBe(false);
  });
  it('says what a profile lacks before applying', () => {
    expect(missingToApply(PREVIEW_RESUME)).toEqual([]);
    expect(missingToApply(null)).toEqual(['your age', 'your TikTok or Instagram']);
    expect(missingToApply({ ...PREVIEW_RESUME, birth_year: null })).toEqual(['your age']);
  });
  it('turns an age into a birth year', () => {
    expect(birthYearFromAge(21, new Date(2026, 10, 20))).toBe(2005);
  });
});

describe('feed', () => {
  const feed = PREVIEW_FEED as FeedListing[];
  it('puts invites first, then the closest niche fit', () => {
    const ordered = orderFeed(feed);
    expect(ordered.slice(0, 2).map((l) => l.application_status)).toEqual(['offered', 'invited']);
    expect(ordered[2].id).toBe('l1');
  });
  it('labels where the creator stands', () => {
    expect(standing(feed[0])).toBeNull();
    expect(standing(feed[1])?.label).toBe('Invited you');
    expect(standing(feed[2])?.label).toBe('Applied');
    expect(standing({ application_status: null, is_member: true })?.label).toBe('You are in');
  });
  it('labels spots', () => {
    expect(spotsLabel({ spots: null, spots_left: null })).toBeNull();
    expect(spotsLabel({ spots: 5, spots_left: 1 })).toBe('1 spot left');
    expect(spotsLabel({ spots: 5, spots_left: 0 })).toBe('Full');
  });
  it('reads a date-only string as a local day', () => {
    expect(dayLabel('2026-11-24')).toBe('Tue, Nov 24');
    expect(dayLabel(null)).toBeNull();
  });
  it('writes the fact line from what is known', () => {
    expect(creatorFactLine({ age: 21, gender: 'female', location: 'Austin, TX' })).toBe('21 · Female · Austin, TX');
    expect(creatorFactLine({ age: null, gender: 'undisclosed', location: null })).toBe('');
  });
});

describe('groupCampaigns', () => {
  it('splits active, applied and past, with work first and invites leading', () => {
    const g = groupCampaigns(PREVIEW_CAMPAIGNS);
    expect(g.active.map((c) => c.company_name)).toEqual(['Inkbound AI', 'FieldVision', 'socialcrumbs']);
    expect(g.applied.map((c) => c.kind).sort()).toEqual(['applied', 'invited', 'offered']);
    expect(g.applied.at(-1)?.kind).toBe('applied');
    expect(g.past).toHaveLength(3);
  });

  it('says what is waiting, or nothing when caught up', () => {
    expect(campaignTodo({ to_make: 2, to_fix: 1, unread: 0, in_review: 3 }).map((t) => t.label)).toEqual(['2 to make', '1 to fix']);
    expect(campaignTodo({ to_make: 0, to_fix: 0, unread: 0, in_review: 0 })).toEqual([]);
  });
});

describe('campaign terms', () => {
  it('labels posts a day', () => {
    expect(postsPerDayLabel({ posts_per_day_min: 2, posts_per_day_max: 3 })).toBe('2 to 3 posts a day');
    expect(postsPerDayLabel({ posts_per_day_min: 1, posts_per_day_max: 1 })).toBe('1 post a day');
    expect(postsPerDayLabel({ posts_per_day_min: 3, posts_per_day_max: 3 })).toBe('3 posts a day');
    expect(postsPerDayLabel({ posts_per_day_min: 4, posts_per_day_max: 2 })).toBe('4 posts a day');
  });
  it('writes the pay pills', () => {
    expect(payHeadline(DEFAULT_TERMS)).toBe('$10/video');
    expect(paySub(DEFAULT_TERMS)).toBe('+$1/1k views');
    expect(payHeadline({ video_post_cents: 1250 })).toBe('$12.50/video');
    expect(paySub({ cents_per_1k_views: 150, view_pay_cap_cents: 20000 })).toBe('+$1.50/1k views');
    expect(paySub({ cents_per_1k_views: 100, view_pay_cap_cents: 0 })).toBeNull();
  });
  it('lists the pay terms without trailing zeros', () => {
    expect(payLines(DEFAULT_TERMS)).toEqual(['$10 a video', '$5 a slideshow', 'Paid at 500 views', '$1 per 1,000 views', 'Up to $300 view pay a post']);
    expect(payLines({ video_post_cents: 2500, static_post_cents: 750, cents_per_1k_views: 250, view_pay_cap_cents: 100000, min_views: 1500 })).toEqual([
      '$25 a video',
      '$7.50 a slideshow',
      'Paid at 1,500 views',
      '$2.50 per 1,000 views',
      'Up to $1,000 view pay a post',
    ]);
  });
  it('leaves out what does not apply', () => {
    expect(payLines({ ...DEFAULT_TERMS, min_views: 0, view_pay_cap_cents: 0 })).toEqual(['$10 a video', '$5 a slideshow']);
  });
  it('gives every preview campaign its own terms', () => {
    expect(PREVIEW_FEED.slice(0, 4).map(payHeadline)).toEqual(['$10/video', '$25/video', '$15/video', '$12.50/video']);
    expect(PREVIEW_FEED.slice(0, 4).map(postsPerDayLabel)).toEqual(['2 to 3 posts a day', '1 post a day', '3 posts a day', '2 to 3 posts a day']);
  });
});

describe('cover colour', () => {
  it('falls back to the first swatch', () => {
    expect(coverColor(null)).toBe(BRAND_COLORS[0]);
    expect(coverColor('blue')).toBe(BRAND_COLORS[0]);
    expect(coverColor('#0d9488')).toBe('#0D9488');
  });
  it('puts white on every swatch and ink on a light colour', () => {
    expect(BRAND_COLORS.some(isLightColor)).toBe(false);
    expect(isLightColor('#FFE066')).toBe(true);
    expect(isLightColor('#FFFFFF')).toBe(true);
  });
});

describe('applicant line', () => {
  it('joins the numbers a creator has', () => {
    expect(applicantStatLine(maya)).toBe('24.6k followers · 842k views · 31 posts');
    expect(applicantStatLine({ followers: null, total_views: 0, posts_live: 0 })).toBe('New to Noni');
    expect(applicantStatLine({ followers: 3200, total_views: 0, posts_live: 1 })).toBe('3.2k followers · 1 post');
  });
});

describe('application messages', () => {
  it('trims a draft and refuses an empty one', () => {
    expect(messageBody('  hi there \n')).toBe('hi there');
    expect(messageBody('   ')).toBeNull();
    expect(messageBody('x'.repeat(MESSAGE_MAX + 50))).toHaveLength(MESSAGE_MAX);
  });
  it('keeps only applications with something unread', () => {
    expect(unreadByApplication([{ application_id: 'a', unread: 2 }, { application_id: 'b', unread: 0 }])).toEqual({ a: 2 });
    expect(unreadByApplication([])).toEqual({});
  });
  it('keeps the same list when a poll brings nothing new', () => {
    const next = PREVIEW_MESSAGES.map((m) => ({ ...m }));
    expect(mergeThread(PREVIEW_MESSAGES, next)).toBe(PREVIEW_MESSAGES);
    expect(mergeThread(null, next)).toBe(next);
    expect(mergeThread(PREVIEW_MESSAGES, next.slice(0, 3))).toHaveLength(3);
    const read = next.map((m) => ({ ...m, read_at: m.read_at ?? '2026-11-25T00:00:00Z' }));
    expect(mergeThread(PREVIEW_MESSAGES, read)).toBe(read);
  });
  it('shows the preview thread from either side, newest last', async () => {
    const company = previewThread('company');
    const creator = previewThread('creator');
    expect((await company.load()).map((m) => m.mine)).toEqual((await creator.load()).map((m) => !m.mine));
    const sent = await creator.send('See you Monday');
    expect(sent).toMatchObject({ mine: true, from_company: false, body: 'See you Monday' });
    expect((await creator.load()).at(-1)).toBe(sent);
  });
});

describe('what a post could earn', () => {
  const t = DEFAULT_TERMS;
  it('pays nothing under the minimum, the base at it, then the rate for every whole 1,000 views', () => {
    expect(payAtViews(t, 0)).toBe(0);
    expect(payAtViews(t, 499)).toBe(0);
    expect(payAtViews(t, 500)).toBe(1000);
    expect(payAtViews(t, 999)).toBe(1000);
    expect(payAtViews(t, 1000)).toBe(1100);
    expect(payAtViews(t, 1999)).toBe(1100);
    expect(payAtViews(t, 100_000)).toBe(11_000);
    expect(payAtViews(t, 500, 'static')).toBe(500);
  });
  it('stops at the cap', () => {
    expect(viewsAtCap(t)).toBe(300_000);
    expect(payAtViews(t, 300_000)).toBe(31_000);
    expect(payAtViews(t, 3_000_000)).toBe(31_000);
    expect(topPayCents(t)).toBe(31_000);
    expect(topPayCents(t, 'static')).toBe(30_500);
  });
  it('counts view pay before the minimum is reached, as the server does', () => {
    expect(payAtViews({ ...t, min_views: 5000 }, 4200)).toBe(400);
    expect(payAtViews({ ...t, min_views: 5000 }, 5000)).toBe(1500);
  });
  it('pays the base alone with no view pay', () => {
    const flat = { ...t, view_pay_cap_cents: 0 };
    expect(hasViewPay(flat)).toBe(false);
    expect(payAtViews(flat, 2_000_000)).toBe(1000);
    expect(viewsAtCap(flat)).toBe(0);
    expect(earnScale(flat)).toBeNull();
    expect(payRangeLabel(flat)).toBe('$10 per video');
  });
  it('writes the range a video can pay', () => {
    expect(payRangeLabel(t)).toBe('$10–$310 per video');
    expect(PREVIEW_FEED.slice(0, 4).map(payRangeLabel)).toEqual(['$10–$310 per video', '$25–$525 per video', '$15–$315 per video', '$12.50–$212.50 per video']);
  });
  it('sizes the chart past the cap in round steps', () => {
    expect(earnScale(t)).toEqual({ maxViews: 380_000, step: 10_000, startViews: 100_000, capViews: 300_000 });
    for (const l of PREVIEW_FEED) {
      const s = earnScale(l);
      if (!s) continue;
      expect(s.maxViews).toBeGreaterThan(s.capViews);
      expect(s.maxViews % s.step).toBe(0);
      expect(s.maxViews / s.step).toBeLessThanOrEqual(60);
      expect(payAtViews(l, s.maxViews)).toBe(topPayCents(l));
    }
  });
  it('draws the line through the same numbers', () => {
    expect(earnCurve(t, 380_000)).toEqual([[0, 0], [500, 50], [500, 1050], [300_000, 31_000], [380_000, 31_000]]);
    expect(earnCurve({ ...t, min_views: 0 }, 380_000)[0]).toEqual([0, 1000]);
    const xs = earnCurve(t, 380_000).map((p) => p[0]);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  });
});

describe('campaign facts', () => {
  it('lists the campaign in its own numbers', () => {
    const facts = campaignFacts(PREVIEW_FEED[0]);
    expect(facts.map((f) => `${f.label} ${f.value}`)).toEqual([
      'Video $10', 'Slideshow $5', 'Per 1k views $1', 'View pay cap $300', 'Paid at 500 views', 'Posts a day 2 to 3', 'Platforms TikTok, Instagram', 'Spots left 9', 'First post In 3 days',
    ]);
  });
  it('leaves out what does not apply', () => {
    const keys = campaignFacts({ ...PREVIEW_FEED[0], view_pay_cap_cents: 0, min_views: 0, spots: null, spots_left: null, start_days: 0, min_age: 21, platforms: ['tiktok'], posts_per_day_min: 1, posts_per_day_max: 1 });
    expect(keys.map((f) => `${f.label} ${f.value}`)).toEqual(['Video $10', 'Slideshow $5', 'Posts a day 1', 'Platform TikTok', 'First post Same day', 'Age 21+']);
  });
});

describe('explore', () => {
  const feed = PREVIEW_FEED as FeedListing[];
  it('pins what waits on the creator whatever the filter', () => {
    for (const f of ['all', 'for_you', 'music']) {
      expect(exploreFeed(feed, f).pinned.map((l) => l.application_status)).toEqual(['offered', 'invited']);
    }
  });
  it('lists open campaigns the creator is not in, and filters them', () => {
    const all = exploreFeed(feed).list;
    expect(all.some((l) => l.application_status === 'offered' || l.application_status === 'invited')).toBe(false);
    expect(all.find((l) => l.id === 'l3')?.application_status).toBe('applied');
    expect(exploreFeed(feed, 'for_you').list.every((l) => l.niche_overlap > 0)).toBe(true);
    expect(exploreFeed(feed, 'music').list.map((l) => l.id)).toEqual(['l10']);
    expect(exploreFeed([{ ...feed[0], is_member: true }, { ...feed[3], status: 'paused' }]).list).toEqual([]);
  });
  it('offers a chip for every niche with an open campaign, the busiest first', () => {
    const niches = feedNiches(feed);
    expect(niches[0]).toBe('lifestyle');
    expect(niches).toContain('music');
    expect(niches).not.toContain('gaming');
    expect(feedNiches([{ ...feed[0], status: 'closed' }])).toEqual([]);
  });
  it('marks a campaign new for a week, until it is opened or applied to', () => {
    const now = Date.parse('2026-11-28T12:00:00Z');
    const l = { id: 'x', opened_at: '2026-11-25T12:00:00Z', application_status: null, is_member: false };
    expect(isFreshListing(l, new Set(), now)).toBe(true);
    expect(isFreshListing(l, new Set(['x']), now)).toBe(false);
    expect(isFreshListing({ ...l, opened_at: '2026-11-20T12:00:00Z' }, new Set(), now)).toBe(false);
    expect(isFreshListing({ ...l, application_status: 'applied' }, new Set(), now)).toBe(false);
    expect(isFreshListing({ ...l, opened_at: null }, new Set(), now)).toBe(false);
  });
  it('orders top posts as a podium', () => {
    const p = (views: number) => ({ views, tiktok_url: 'https://www.tiktok.com/x', instagram_url: null, posted_at: null });
    expect(podium([p(5), p(50), p(20), p(1)]).map((x) => [x.rank, x.views])).toEqual([[2, 20], [1, 50], [3, 5]]);
    expect(podium([p(7)]).map((x) => x.rank)).toEqual([1]);
    expect(podium([])).toEqual([]);
  });
});
