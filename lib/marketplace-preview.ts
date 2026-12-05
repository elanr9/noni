/** Sample marketplace data for the dev-preview routes. Never imported by a real screen. */
import { DEFAULT_TERMS, type CreatorCampaign, type CreatorResume, type FeedListing, type Listing, type ListingBrief, type MarketCreator, type ThreadMessage, type TopPost } from './marketplace';

const CONTRACT = `1. The work. The Creator makes short videos and posts for the Company from the briefs in Noni and posts them on the Creator's own accounts. The Creator must post 2 to 3 posts a day. This is required, not a target. If the Creator posts fewer than 2 posts on a day they are due, the Company may end this agreement at once. The first post is due within 3 days of signing.

2. Pay. Noni tracks views and pays the Creator on the Company's behalf.
Video: $10 once it is live and has 500 views on TikTok or Instagram
Slideshow: $5 once it is live and has 500 views on TikTok or Instagram
Views: $1 for every 1,000 views, TikTok and Instagram combined, in the 30 days after posting, up to $300 a post
Payout: every Sunday to the Creator's bank
Only posts approved in Noni are paid. Drafts and unpublished posts are not paid.

3. Approval. Every post is reviewed in Noni before it goes live. Posts stay up for at least 90 days.

4. Content rights. The Creator keeps ownership of the content. The Creator gives the Company a worldwide, royalty free licence with no end date to use, copy, edit and share the content made under this agreement. The Company may repost it on its own social accounts, website and app store pages, run it as paid ads, cut it together with other clips, and add captions, music or its logo.

12. Ending it. Either side can end this agreement at any time in Noni. Posts approved before it ends are still paid.`;

/** The agreement as written for one creator once the company accepts. */
export const PREVIEW_OFFER_CONTRACT = `This Creator Agreement is made on November 26, 2026 between Inkbound AI ("the Company") and Maya Torres ("the Creator") for the campaign "Tattoo ideas in seconds". It starts the day the Creator signs.\n\n${CONTRACT}`;

const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString();

/** A drawn stand-in for a company logo, so the previews show the logo tile without the network. Left unencoded: react-native-web encodes svg data URIs itself. */
function logo(bg: string, fg: string, mark: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" fill="${bg}"/>${mark.replace(/FG/g, fg)}</svg>`;
  return `data:image/svg+xml;utf8,${svg}`;
}
const LOGOS = {
  ink: logo('#6D4AE0', '#FFFFFF', '<path d="M48 18c12 16 20 27 20 38a20 20 0 0 1-40 0c0-11 8-22 20-38z" fill="FG"/>'),
  fuel: logo('#FFF3E6', '#F97316', '<path d="M54 14 28 52h16l-4 30 28-40H52z" fill="FG"/>'),
  north: logo('#1F2937', '#FBBF24', '<path d="M16 70 40 30l12 20 8-12 20 32z" fill="FG"/>'),
  tandem: logo('#FFFFFF', '#0D9488', '<circle cx="36" cy="48" r="18" fill="none" stroke="FG" stroke-width="9"/><circle cx="60" cy="48" r="18" fill="none" stroke="FG" stroke-width="9"/>'),
  halo: logo('#E11D48', '#FFFFFF', '<circle cx="48" cy="48" r="22" fill="none" stroke="FG" stroke-width="10"/>'),
};

function feed(over: Partial<FeedListing> & Pick<FeedListing, 'id' | 'company_name' | 'title'>): FeedListing {
  return {
    company_id: `co-${over.id}`,
    company_website: null,
    status: 'open',
    tagline: null,
    about: null,
    requirements: null,
    niches: [],
    platforms: ['tiktok', 'instagram'],
    posts_per_week: 14,
    spots: null,
    spots_left: null,
    min_age: 18,
    start_days: 3,
    contract_title: 'Creator agreement',
    contract_body: CONTRACT,
    contract_version: 1,
    opened_at: day(2),
    creator_count: 0,
    is_member: false,
    application_id: null,
    application_status: null,
    application_origin: null,
    invite_message: null,
    signed_at: null,
    start_date: null,
    decision_note: null,
    niche_overlap: 0,
    logo_path: null,
    brand_color: '#1BA6EE',
    ...DEFAULT_TERMS,
    ...over,
  };
}

export const PREVIEW_FEED: FeedListing[] = [
  feed({
    id: 'l1',
    company_name: 'Inkbound AI',
    company_website: 'www.inkbound.ai',
    company_tiktok: 'inkbound.ai',
    company_instagram: 'inkboundai',
    brief_count: 4,
    title: 'Study creators for Inkbound',
    tagline: 'Make videos about the app that turns your notes into essays you actually understand.',
    about: 'Inkbound is a writing app for students. You paste your notes, it helps you outline, draft and cite. 40,000 students use it every week.',
    requirements: 'College students who post study or day in the life content and are comfortable talking to camera.',
    niches: ['education', 'tech', 'lifestyle'],
    posts_per_week: 14,
    brand_color: '#6D4AE0',
    logo_path: LOGOS.ink,
    spots: 25,
    spots_left: 9,
    creator_count: 16,
    niche_overlap: 2,
  }),
  feed({
    id: 'l2',
    company_name: 'Lumen Skin',
    title: 'Morning routine creators',
    tagline: 'Three step skincare that fits in a gym bag.',
    niches: ['fashion_beauty', 'lifestyle', 'fitness'],
    posts_per_week: 7,
    posts_per_day_min: 1,
    posts_per_day_max: 1,
    video_post_cents: 2500,
    static_post_cents: 1000,
    cents_per_1k_views: 200,
    view_pay_cap_cents: 50000,
    min_views: 1000,
    brand_color: '#D0397A',
    creator_count: 41,
    application_id: 'a2',
    application_status: 'invited',
    application_origin: 'invited',
    invite_message: 'Hey Maya, your get ready with me videos are exactly our vibe. We would love to have you on the team.',
    niche_overlap: 1,
  }),
  feed({
    id: 'l3',
    company_name: 'Fuel Bar',
    title: 'Gym and run creators',
    tagline: 'Protein bars that do not taste like chalk.',
    niches: ['fitness', 'food', 'sports'],
    posts_per_week: 21,
    posts_per_day_min: 3,
    posts_per_day_max: 3,
    video_post_cents: 1500,
    static_post_cents: 750,
    brand_color: '#F97316',
    logo_path: LOGOS.fuel,
    spots: 40,
    spots_left: 31,
    creator_count: 9,
    application_id: 'a3',
    application_status: 'applied',
    application_origin: 'applied',
    signed_at: day(1),
  }),
  feed({
    id: 'l4',
    company_name: 'Pocket Budget',
    title: 'Money creators, new or pro',
    tagline: 'The budgeting app that texts you before you overspend.',
    niches: ['finance', 'tech'],
    posts_per_week: 14,
    video_post_cents: 1250,
    cents_per_1k_views: 150,
    view_pay_cap_cents: 20000,
    min_views: 0,
    brand_color: '#0D9488',
    creator_count: 22,
  }),
  feed({
    id: 'l5',
    company_name: 'Northpeak Coffee',
    title: 'Morning brew creators',
    tagline: 'Single origin coffee, roasted the week it ships.',
    about: 'Northpeak roasts in small batches in Denver and ships within five days. 12,000 subscribers.',
    niches: ['food', 'lifestyle'],
    video_post_cents: 2000,
    cents_per_1k_views: 300,
    view_pay_cap_cents: 100000,
    brand_color: '#0F172A',
    logo_path: LOGOS.north,
    opened_at: day(0.2),
    niche_overlap: 1,
    creator_count: 12,
  }),
  feed({
    id: 'l6',
    company_name: 'Tandem',
    title: 'Language learners',
    tagline: 'Practise a language with a real person, ten minutes a day.',
    niches: ['education', 'travel'],
    posts_per_day_min: 1,
    posts_per_day_max: 2,
    brand_color: '#0D9488',
    logo_path: LOGOS.tandem,
    opened_at: day(1),
    niche_overlap: 1,
    spots: 30,
    spots_left: 4,
  }),
  feed({
    id: 'l7',
    company_name: 'Orbit Fitness',
    title: 'Home workout creators',
    tagline: 'Twenty minute workouts with no equipment.',
    niches: ['fitness', 'sports'],
    video_post_cents: 1500,
    brand_color: '#16A34A',
    opened_at: day(12),
    application_id: 'a7',
    application_status: 'offered',
    application_origin: 'applied',
    contract_body: PREVIEW_OFFER_CONTRACT,
  }),
  feed({
    id: 'l8',
    company_name: 'Halo Sleep',
    title: 'Night routine creators',
    tagline: 'A sleep mask that plays your wind down playlist.',
    niches: ['lifestyle', 'home_family'],
    video_post_cents: 3000,
    static_post_cents: 1500,
    cents_per_1k_views: 250,
    view_pay_cap_cents: 75000,
    brand_color: '#E11D48',
    logo_path: LOGOS.halo,
    opened_at: day(3),
    niche_overlap: 1,
  }),
  feed({
    id: 'l9',
    company_name: 'Sunny Side Pets',
    title: 'Dog and cat creators',
    tagline: 'Fresh pet food, portioned for your pet.',
    niches: ['home_family', 'lifestyle'],
    brand_color: '#FFD60A',
    opened_at: day(9),
    spots: 20,
    spots_left: 0,
  }),
  feed({
    id: 'l10',
    company_name: 'Verse',
    title: 'Music discovery creators',
    tagline: 'One new song a day from an artist you have never heard.',
    niches: ['music', 'entertainment'],
    video_post_cents: 1000,
    view_pay_cap_cents: 0,
    brand_color: '#6D4AE0',
    opened_at: day(20),
  }),
  feed({
    id: 'l11',
    company_name: 'Mosaic Maps',
    title: 'City guide creators',
    tagline: 'Save every place a friend recommends on one map.',
    niches: ['travel', 'food', 'tech'],
    video_post_cents: 1750,
    cents_per_1k_views: 125,
    view_pay_cap_cents: 40000,
    brand_color: '#1BA6EE',
    opened_at: day(5),
  }),
  feed({
    id: 'l12',
    company_name: 'Driftwood Surf Co',
    title: 'Beach and surf creators',
    tagline: 'Wetsuits made from recycled fishing nets.',
    niches: ['sports', 'travel', 'fashion_beauty'],
    video_post_cents: 4000,
    static_post_cents: 2000,
    cents_per_1k_views: 500,
    view_pay_cap_cents: 250000,
    brand_color: '#F97316',
    opened_at: day(15),
    niche_overlap: 1,
  }),
];

export const PREVIEW_RESUME: CreatorResume = {
  user_id: 'me',
  instagram: 'mayamakes',
  tiktok: 'mayamakes',
  experience: 'some',
  best_campaign: 'Did 12 videos for a planner brand, two passed 200k views.',
  niches: ['education', 'lifestyle', 'fashion_beauty'],
  portfolio: [{ url: 'https://www.tiktok.com/@mayamakes/video/7300000000000000001' }],
  bio: 'Junior at UT Austin. Study vlogs, get ready with me, honest reviews.',
  gender: 'female',
  birth_year: new Date().getFullYear() - 21,
  location: 'Austin',
  country: 'US',
  languages: ['english', 'spanish'],
  youtube: null,
  tiktok_followers: 18400,
  instagram_followers: 6200,
  youtube_followers: null,
  listed: true,
};

export const PREVIEW_LISTING: Listing = {
  id: 'l1',
  company_id: 'co-l1',
  status: 'open',
  title: 'Study creators for Inkbound',
  tagline: 'Make videos about the app that turns your notes into essays you actually understand.',
  about: 'Inkbound is a writing app for students. You paste your notes, it helps you outline, draft and cite.',
  requirements: 'College students who post study or day in the life content and are comfortable talking to camera.',
  niches: ['education', 'tech', 'lifestyle'],
  platforms: ['tiktok', 'instagram'],
  posts_per_week: 14,
  spots: 25,
  min_age: 18,
  start_days: 3,
  contract_title: 'Creator agreement',
  contract_body: CONTRACT,
  contract_version: 1,
  opened_at: day(6),
  brand_color: '#6D4AE0',
  website: 'www.inkbound.ai',
  tiktok: 'inkbound.ai',
  instagram: null,
  ...DEFAULT_TERMS,
};

/** The company's outlines, as the campaign page shows them. */
export const PREVIEW_BRIEFS: ListingBrief[] = [
  { title: 'The essay I wrote in one night', type: 'Talking Head', notes: 'Video on the night you wrote a whole essay and how you did it' },
  { title: 'Three study apps I actually use', type: 'Slideshow', notes: 'Slideshow on the 3 study apps you open every day' },
  { title: 'My notes before and after', type: 'Talking Head', notes: null },
];

function creator(over: Partial<MarketCreator> & Pick<MarketCreator, 'creator_id' | 'full_name'>): MarketCreator {
  return {
    avatar_path: null,
    age: null,
    gender: null,
    location: null,
    bio: null,
    instagram: null,
    tiktok: null,
    youtube: null,
    followers: null,
    tiktok_followers: null,
    instagram_followers: null,
    youtube_followers: null,
    country: null,
    languages: [],
    experience: null,
    campaigns_done: null,
    best_campaign: null,
    niches: [],
    styles: [],
    on_camera: null,
    weekly_capacity: null,
    portfolio: [],
    total_views: 0,
    posts_live: 0,
    total_earned_cents: 0,
    companies_count: 0,
    joined_at: day(20),
    is_member: false,
    match_score: 50,
    match_reason: null,
    match_ai: true,
    application_id: null,
    application_status: null,
    application_origin: null,
    application_note: null,
    signed_name: null,
    signed_at: null,
    start_date: null,
    applied_at: null,
    ...over,
  };
}

export const PREVIEW_CREATORS: MarketCreator[] = [
  creator({
    creator_id: 'c1',
    full_name: 'Maya Torres',
    age: 21,
    gender: 'female',
    location: 'Austin, TX',
    tiktok: 'mayamakes',
    instagram: 'mayamakes',
    followers: 24600,
    experience: 'some',
    campaigns_done: '1-5',
    best_campaign: 'Did 12 videos for a planner brand, two passed 200k views.',
    bio: 'Junior at UT Austin. Study vlogs, get ready with me, honest reviews.',
    niches: ['education', 'lifestyle', 'fashion_beauty'],
    weekly_capacity: '3-5',
    portfolio: [{ url: 'https://www.tiktok.com/@mayamakes/video/7300000000000000001' }, { url: 'https://www.tiktok.com/@mayamakes/video/7300000000000000002' }],
    total_views: 842000,
    posts_live: 31,
    total_earned_cents: 118400,
    companies_count: 1,
    match_score: 94,
    match_reason: 'Study vlogger at a big campus with 842k views on past Noni posts.',
    application_id: 'a1',
    application_status: 'applied',
    application_origin: 'applied',
    application_note: 'I already use Inkbound for my comp lit papers. I can show it in my real study sessions.',
    signed_name: 'Maya Torres',
    signed_at: day(0.4),
    applied_at: day(0.4),
  }),
  creator({
    creator_id: 'c2',
    full_name: 'Devon Park',
    age: 23,
    gender: 'male',
    location: 'Columbus, OH',
    tiktok: 'devonstudies',
    followers: 9100,
    experience: 'pro',
    campaigns_done: '5-20',
    niches: ['education', 'tech', 'finance'],
    total_views: 412000,
    posts_live: 58,
    total_earned_cents: 96200,
    companies_count: 2,
    match_score: 88,
    match_reason: 'Tech and study creator who has shipped 58 paid posts on time.',
  }),
  creator({
    creator_id: 'c3',
    full_name: 'Priya Nair',
    age: 19,
    gender: 'female',
    location: 'Atlanta, GA',
    instagram: 'priya.notes',
    followers: 3200,
    experience: 'new',
    niches: ['education', 'lifestyle'],
    total_views: 0,
    posts_live: 0,
    total_earned_cents: 0,
    match_score: 76,
    match_reason: 'Brand new, but posts note taking content to exactly your audience.',
  }),
  creator({
    creator_id: 'c4',
    full_name: 'Jordan Blake',
    age: 27,
    gender: 'nonbinary',
    location: 'Denver, CO',
    tiktok: 'jordanlifts',
    followers: 132000,
    experience: 'pro',
    campaigns_done: '20+',
    niches: ['fitness', 'food'],
    total_views: 2400000,
    posts_live: 120,
    total_earned_cents: 412000,
    companies_count: 3,
    match_score: 41,
    match_reason: 'Huge reach, but a gym audience with little overlap with students.',
  }),
];

const CAMPAIGN_BASE: Omit<CreatorCampaign, 'kind' | 'company_id' | 'company_name' | 'logo_path'> = { listing_id: null, title: null, posts_per_week: 3, application_id: null, application_status: null, invite_message: null, is_active: false, since: '2026-11-10T12:00:00Z', start_date: null, to_fix: 0, to_make: 0, in_review: 0, posted: 0, unread: 0, earned_month_cents: 0, earned_total_cents: 0 };

/** My campaigns sample: three live companies, two applications, one past. */
export const PREVIEW_CAMPAIGNS: CreatorCampaign[] = [
  { ...CAMPAIGN_BASE, kind: 'active', company_id: 'c-ink', company_name: 'Inkbound AI', logo_path: LOGOS.ink, title: 'Tattoo ideas in seconds', listing_id: 'l1', is_active: true, to_make: 2, unread: 1, in_review: 1, posted: 14, earned_month_cents: 18400 },
  { ...CAMPAIGN_BASE, kind: 'active', company_id: 'c-fv', company_name: 'FieldVision', logo_path: null, title: 'Soccer film breakdowns', to_fix: 1, posted: 6, earned_month_cents: 7600 },
  { ...CAMPAIGN_BASE, kind: 'active', company_id: 'c-crumbs', company_name: 'socialcrumbs', logo_path: null, title: 'socialcrumbs', posted: 3, earned_month_cents: 3100 },
  { ...CAMPAIGN_BASE, kind: 'invited', company_id: 'c-glow', company_name: 'Glowday', logo_path: null, title: 'Morning skincare in 30 seconds', listing_id: 'l-glow', application_id: 'a-glow', application_status: 'invited', invite_message: 'Loved your GRWM videos. Want in?' },
  { ...CAMPAIGN_BASE, kind: 'offered', company_id: 'co-l7', company_name: 'Orbit Fitness', logo_path: null, title: 'Home workout creators', listing_id: 'l7', application_id: 'a7', application_status: 'offered' },
  { ...CAMPAIGN_BASE, kind: 'applied', company_id: 'c-lift', company_name: 'Liftly', logo_path: LOGOS.fuel, title: 'Gym form checks', listing_id: 'l-lift', application_status: 'applied' },
  { ...CAMPAIGN_BASE, kind: 'past', company_id: 'c-old', company_name: 'Snackbox', logo_path: null, title: 'Snackbox', application_status: 'left', posted: 9, earned_total_cents: 12900 },
  { ...CAMPAIGN_BASE, kind: 'past', company_id: 'co-l9', company_name: 'Sunny Side Pets', logo_path: null, title: 'Dog and cat creators', listing_id: 'l9', application_status: 'declined' },
  { ...CAMPAIGN_BASE, kind: 'past', company_id: 'c-quill', company_name: 'Quill Notes', logo_path: LOGOS.tandem, title: 'Study with me', listing_id: 'l-quill', application_status: 'withdrawn' },
];

const minutesAgo = (n: number) => new Date(Date.now() - n * 6e4).toISOString();

/** A sample thread between Inkbound AI and Maya, as the company reads it. */
export const PREVIEW_MESSAGES: ThreadMessage[] = [
  { id: 'm1', from_company: false, mine: false, body: 'Hi! I applied this morning. Happy to send more videos if that helps.', created_at: minutesAgo(190), read_at: minutesAgo(120) },
  { id: 'm2', from_company: true, mine: true, body: 'Hey Maya, loved the comp lit study session one. Do you film in your dorm or the library?', created_at: minutesAgo(118), read_at: minutesAgo(90) },
  { id: 'm3', from_company: false, mine: false, body: 'Both. Library on weekdays, dorm desk at night.', created_at: minutesAgo(88), read_at: minutesAgo(60) },
  { id: 'm4', from_company: false, mine: false, body: 'I can start this week.', created_at: minutesAgo(87), read_at: minutesAgo(60) },
  { id: 'm5', from_company: true, mine: true, body: 'Perfect. Two posts a day works for you?', created_at: minutesAgo(40), read_at: null },
  { id: 'm6', from_company: false, mine: false, body: 'Yes, easily.', created_at: minutesAgo(3), read_at: null },
];

/** An in-memory thread for the previews. `side` picks whose bubbles are mine. */
export function previewThread(side: 'company' | 'creator' = 'company', start: ThreadMessage[] = PREVIEW_MESSAGES) {
  let rows = start.map((m) => ({ ...m, mine: m.from_company === (side === 'company') }));
  return {
    load: async () => rows,
    send: async (body: string) => {
      const sent: ThreadMessage = { id: `m-${rows.length + 1}-${Date.now()}`, from_company: side === 'company', mine: true, body, created_at: new Date().toISOString(), read_at: null };
      rows = [...rows, sent];
      return sent;
    },
  };
}

/** Three live posts for the "Top posts" strip, and drawn stand-ins for their thumbnails. */
export const PREVIEW_TOP_POSTS: TopPost[] = [
  { views: 1_240_000, tiktok_url: 'https://www.tiktok.com/@mayamakes/video/7300000000000000001', instagram_url: null, posted_at: day(18) },
  { views: 486_000, tiktok_url: 'https://www.tiktok.com/@devonfilms/video/7300000000000000002', instagram_url: 'https://www.instagram.com/reel/C0000000001/', posted_at: day(9) },
  { views: 212_300, tiktok_url: null, instagram_url: 'https://www.instagram.com/reel/C0000000002/', posted_at: day(4) },
];

const FRAMES = [
  ['#2B2D42', '#EF8354'],
  ['#3D5A80', '#EE6C4D'],
];

/** Stands in for the public thumbnail lookup: the first two posts get a drawn frame, the third has none. */
export async function previewTopPostThumb(post: TopPost): Promise<string | null> {
  const i = PREVIEW_TOP_POSTS.findIndex((p) => p.views === post.views);
  const frame = FRAMES[i];
  if (!frame) return null;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="90" height="160" viewBox="0 0 90 160"><rect width="90" height="160" fill="${frame[0]}"/><circle cx="45" cy="70" r="22" fill="${frame[1]}"/><rect x="14" y="100" width="62" height="70" rx="26" fill="${frame[1]}"/></svg>`;
  return `data:image/svg+xml;utf8,${svg}`;
}

/** What turns a feed row into one the creator signed and joined yesterday. */
export const PREVIEW_MEMBER = {
  application_id: 'a-in',
  application_status: 'accepted',
  is_member: true,
  signed_at: day(1),
  start_date: day(-2).slice(0, 10),
} as const satisfies Partial<FeedListing>;
