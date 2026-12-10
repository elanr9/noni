// Reads one TikTok or Instagram post: caption, transcript (the platform's own
// subtitles, then Deepgram) or slide text (Claude vision OCR). A TikTok is read
// straight from its own page (owner 2026-12-09: Apify is for Scout); the Apify
// actor is only what is tried when the page cannot be read. Shared by ingest-brief
// and study-reference so a reference is scraped once and studied once.

import { askClaudeVision, parseClaudeJson } from './wp8.ts';

export type SourcePost = {
  platform: 'tiktok' | 'instagram';
  caption: string;
  media_url: string | null;
  /** What a fetch of media_url has to send: TikTok's own video links only answer the visit that was given them. */
  media_headers?: Record<string, string>;
  transcript_url: string | null;
  image_urls: string[];
  format: 'video' | 'photo_carousel';
  /** What the actor reported about the post itself. Absent on reads that predate it. */
  meta?: PostMeta;
};

/** Post metadata as the Apify actors return it. Null where the platform or actor gives nothing. */
export type PostMeta = {
  author: string | null;
  author_followers: number | null;
  duration_ms: number | null;
  posted_at: string | null;
  hashtags: string[];
  cover_url: string | null;
  sound_title: string | null;
  sound_original: boolean | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
};

/** A count the actor reported, or null. Instagram reports -1 for hidden likes. */
function count(n: unknown): number | null {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function isoDate(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw) return null;
  const t = Date.parse(raw);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

// Ten covers almost every slideshow, so a remix can keep the slide count.
const MAX_OCR_SLIDES = 10;

async function apifyRun(actor: string, input: Record<string, unknown>): Promise<unknown[]> {
  const token = Deno.env.get('APIFY_API_TOKEN');
  if (!token) throw new Error('APIFY_API_TOKEN not set');
  const res = await fetch(
    `https://api.apify.com/v2/acts/${actor}/run-sync-get-dataset-items?token=${token}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(240000),
    },
  );
  if (!res.ok) throw new Error(`Apify ${actor} ${res.status}: ${await res.text()}`);
  return (await res.json()) as unknown[];
}

type SubtitleLink = {
  language?: string;
  downloadLink?: string;
  source?: string;
};

type TikTokItem = {
  text?: string;
  mediaUrls?: string[];
  createTimeISO?: string;
  playCount?: number;
  diggCount?: number;
  commentCount?: number;
  shareCount?: number;
  collectCount?: number;
  hashtags?: Array<{ name?: string }>;
  authorMeta?: { name?: string; fans?: number };
  musicMeta?: { playUrl?: string; musicName?: string; musicOriginal?: boolean };
  videoMeta?: {
    transcriptionLink?: string;
    downloadAddr?: string;
    subtitleLinks?: SubtitleLink[];
    duration?: number;
    coverUrl?: string;
    originalCoverUrl?: string;
  };
  imagePost?: { images?: Array<{ imageURL?: { urlList?: string[] } }> };
  slideshowImageLinks?: Array<{ downloadLink?: string }>;
};

/** English speech first, then any other subtitle file the actor returned. */
function pickSubtitle(links: SubtitleLink[] | undefined): string | null {
  if (!links?.length) return null;
  const scored = links
    .filter((l) => Boolean(l.downloadLink))
    .map((l) => {
      const lang = l.language ?? '';
      const source = l.source ?? '';
      let score = 0;
      if (/^en/i.test(lang)) score += 4;
      if (/asr|whisper/i.test(source)) score += 2;
      if (/^mt$/i.test(source) || /machine/i.test(source)) score -= 1;
      return { link: l.downloadLink as string, score };
    })
    .sort((a, b) => b.score - a.score);
  return scored[0]?.link ?? null;
}

const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

type TikTokPageItem = {
  desc?: string;
  createTime?: string | number;
  video?: {
    duration?: number;
    playAddr?: string;
    downloadAddr?: string;
    cover?: string;
    originCover?: string;
    subtitleInfos?: { LanguageCodeName?: string; Format?: string; Source?: string; Url?: string }[];
  };
  author?: { uniqueId?: string };
  authorStats?: { followerCount?: number };
  music?: { title?: string; original?: boolean };
  stats?: { playCount?: unknown; diggCount?: unknown; commentCount?: unknown; shareCount?: unknown; collectCount?: unknown };
  challenges?: { title?: string }[];
  imagePost?: { images?: { imageURL?: { urlList?: string[] } }[] };
};

/** The post as TikTok's own page describes it to a browser. Pure, so it is tested on a saved page. */
export function parseTikTokPage(html: string): TikTokPageItem | null {
  const raw = /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as { __DEFAULT_SCOPE__?: Record<string, { itemInfo?: { itemStruct?: TikTokPageItem } }> };
    const item = data.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
    return item && (item.video || item.imagePost) ? item : null;
  } catch {
    return null;
  }
}

const num = (n: unknown): number | null => count(typeof n === 'string' ? Number(n) : n);

/** A SourcePost from the page's own data. `cookie` is what the page set, which its video links ask for. */
export function tiktokPagePost(i: TikTokPageItem, cookie: string): SourcePost {
  const imageUrls = (i.imagePost?.images ?? []).map((img) => img.imageURL?.urlList?.[0]).filter((u): u is string => Boolean(u));
  const isCarousel = imageUrls.length > 0;
  const media = isCarousel ? null : i.video?.playAddr || i.video?.downloadAddr || null;
  const subs = (i.video?.subtitleInfos ?? []).filter((s) => s.Url && /vtt/i.test(s.Format ?? 'webvtt'));
  // Speech as it was said first (ASR), in English when there is a choice; a machine translation last.
  const sub = subs.sort((a, b) => {
    const score = (s: (typeof subs)[number]) => (/^en/i.test(s.LanguageCodeName ?? '') ? 4 : 0) + (/asr/i.test(s.Source ?? '') ? 2 : 0) - (/^mt$/i.test(s.Source ?? '') ? 1 : 0);
    return score(b) - score(a);
  })[0];
  const created = Number(i.createTime);
  const headers = { 'User-Agent': BROWSER_UA, Referer: 'https://www.tiktok.com/', ...(cookie ? { Cookie: cookie } : {}) };
  return {
    platform: 'tiktok',
    caption: i.desc ?? '',
    media_url: media,
    ...(media ? { media_headers: headers } : {}),
    transcript_url: isCarousel ? null : sub?.Url ?? null,
    image_urls: imageUrls,
    format: isCarousel ? 'photo_carousel' : 'video',
    meta: {
      author: i.author?.uniqueId || null,
      author_followers: num(i.authorStats?.followerCount),
      duration_ms: !isCarousel && typeof i.video?.duration === 'number' && i.video.duration > 0 ? Math.round(i.video.duration * 1000) : null,
      posted_at: Number.isFinite(created) && created > 0 ? new Date(created * 1000).toISOString() : null,
      hashtags: (i.challenges ?? []).map((c) => c.title ?? '').filter(Boolean),
      cover_url: i.video?.originCover || i.video?.cover || imageUrls[0] || null,
      sound_title: i.music?.title || null,
      sound_original: typeof i.music?.original === 'boolean' ? i.music.original : null,
      views: num(i.stats?.playCount),
      likes: num(i.stats?.diggCount),
      comments: num(i.stats?.commentCount),
      shares: num(i.stats?.shareCount),
      saves: num(i.stats?.collectCount),
    },
  };
}

/** A TikTok read from its own page, the way a browser opens it. Null when the page does not carry the post. */
async function scrapeTikTokPage(url: string): Promise<SourcePost | null> {
  const res = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en-US,en;q=0.9' },
    redirect: 'follow',
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    console.warn(`tiktok page: answered ${res.status}`);
    return null;
  }
  const cookie = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).filter(Boolean).join('; ');
  const item = parseTikTokPage(await res.text());
  if (!item) {
    console.warn('tiktok page: no post in the page (blocked, private or deleted)');
    return null;
  }
  return tiktokPagePost(item, cookie);
}

async function scrapeTikTok(url: string, options: ScrapeOptions = {}): Promise<SourcePost | null> {
  // The page itself first. The actor is only for a page that would not give the post up.
  try {
    const direct = await scrapeTikTokPage(url);
    if (direct) return direct;
  } catch (e) {
    console.warn('tiktok page failed:', e instanceof Error ? e.message : e);
  }
  const items = (await apifyRun('clockworks~tiktok-scraper', {
    postURLs: [url],
    // Always transcribe. A video that already has a foreign machine
    // translation would otherwise come back with no English speech.
    downloadSubtitlesOptions: 'TRANSCRIBE_ALL_VIDEOS',
    // A charged add-on: the actor copies the video into its key-value store
    // and returns that link in mediaUrls. TikTok's own CDN links need the
    // scraper's cookies, so this is the only video URL another service can fetch.
    ...(options.downloadVideo ? { shouldDownloadVideos: true, shouldDownloadCovers: true } : {}),
  })) as TikTokItem[];
  const i = items[0];
  if (!i) return null;
  const slides = (i.imagePost?.images ?? [])
    .map((img) => img.imageURL?.urlList?.[0])
    .filter((u): u is string => Boolean(u));
  const fallbackSlides = (i.slideshowImageLinks ?? [])
    .map((l) => l.downloadLink)
    .filter((u): u is string => Boolean(u));
  const imageUrls = slides.length > 0 ? slides : fallbackSlides;
  const isCarousel = imageUrls.length > 0;
  const transcript =
    i.videoMeta?.transcriptionLink ?? pickSubtitle(i.videoMeta?.subtitleLinks) ?? null;
  return {
    platform: 'tiktok',
    caption: i.text ?? '',
    media_url: isCarousel
      ? null
      : i.mediaUrls?.[0] ?? i.videoMeta?.downloadAddr ?? i.musicMeta?.playUrl ?? null,
    transcript_url: isCarousel ? null : transcript,
    image_urls: imageUrls,
    format: isCarousel ? 'photo_carousel' : 'video',
    meta: {
      author: i.authorMeta?.name?.replace(/^@/, '') || null,
      author_followers: count(i.authorMeta?.fans),
      duration_ms:
        !isCarousel && typeof i.videoMeta?.duration === 'number' && i.videoMeta.duration > 0
          ? Math.round(i.videoMeta.duration * 1000)
          : null,
      posted_at: isoDate(i.createTimeISO),
      hashtags: (i.hashtags ?? []).map((h) => h.name ?? '').filter(Boolean),
      cover_url: i.videoMeta?.coverUrl ?? i.videoMeta?.originalCoverUrl ?? imageUrls[0] ?? null,
      sound_title: i.musicMeta?.musicName || null,
      sound_original: typeof i.musicMeta?.musicOriginal === 'boolean' ? i.musicMeta.musicOriginal : null,
      views: count(i.playCount),
      likes: count(i.diggCount),
      comments: count(i.commentCount),
      shares: count(i.shareCount),
      saves: count(i.collectCount),
    },
  };
}

type InstagramItem = {
  type?: string;
  caption?: string;
  videoUrl?: string;
  images?: string[];
  displayUrl?: string;
  timestamp?: string;
  hashtags?: string[];
  ownerUsername?: string;
  videoDuration?: number;
  videoViewCount?: number;
  videoPlayCount?: number;
  likesCount?: number;
  commentsCount?: number;
  musicInfo?: { song_name?: string; uses_original_audio?: boolean };
};

async function scrapeInstagram(url: string): Promise<SourcePost | null> {
  const items = (await apifyRun('apify~instagram-scraper', {
    directUrls: [url],
    resultsType: 'posts',
    resultsLimit: 1,
  })) as InstagramItem[];
  const i = items[0];
  if (!i) return null;
  // A single photo is a one slide carousel: it has no video to read.
  const single = i.type === 'Image' && !i.videoUrl && i.displayUrl ? [i.displayUrl] : null;
  const isCarousel = !!single || (i.type === 'Sidecar' && (i.images?.length ?? 0) > 0);
  return {
    platform: 'instagram',
    caption: i.caption ?? '',
    media_url: isCarousel ? null : i.videoUrl ?? null,
    transcript_url: null,
    image_urls: isCarousel ? (single ?? i.images ?? []) : [],
    format: isCarousel ? 'photo_carousel' : 'video',
    meta: {
      author: i.ownerUsername || null,
      author_followers: null,
      duration_ms:
        !isCarousel && typeof i.videoDuration === 'number' && i.videoDuration > 0
          ? Math.round(i.videoDuration * 1000)
          : null,
      posted_at: isoDate(i.timestamp),
      hashtags: (i.hashtags ?? []).filter((h) => typeof h === 'string' && h.length > 0),
      cover_url: i.displayUrl ?? i.images?.[0] ?? null,
      sound_title: i.musicInfo?.song_name || null,
      sound_original:
        typeof i.musicInfo?.uses_original_audio === 'boolean' ? i.musicInfo.uses_original_audio : null,
      views: count(i.videoPlayCount) ?? count(i.videoViewCount),
      likes: count(i.likesCount),
      comments: count(i.commentsCount),
      // The actor does not return shares or saves for Instagram.
      shares: null,
      saves: null,
    },
  };
}

export type ScrapeOptions = {
  /** TikTok only: have the actor store the video so its link can be fetched by other services. */
  downloadVideo?: boolean;
};

/** The scrape alone, with metadata: no transcription and no OCR. Null when the post cannot be read. */
export async function scrapeSocialPost(url: string, options: ScrapeOptions = {}): Promise<SourcePost | null> {
  const host = socialHost(url);
  if (!host) return null;
  return host === 'tiktok' ? await scrapeTikTok(url, options) : await scrapeInstagram(url);
}

/** An Apify storage link with the account token added, which private stores need. Other hosts pass through. */
export function withApifyToken(url: string): string {
  const token = Deno.env.get('APIFY_API_TOKEN');
  try {
    const parsed = new URL(url);
    if (token && /(^|\.)apify\.com$/i.test(parsed.hostname)) {
      parsed.searchParams.set('token', token);
      return parsed.href;
    }
  } catch {
    // Not a URL; the caller's fetch will fail on it.
  }
  return url;
}

export type SubtitleCue = { text: string; start_ms: number; end_ms: number };

function cueTimeMs(raw: string): number | null {
  const m = raw.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/);
  if (!m) return null;
  return (Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000 + Number(m[4].padEnd(3, '0'));
}

/** WebVTT or SRT down to timed cues. Empty for a plain transcript. */
export function parseSubtitleCues(raw: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  let open: SubtitleCue | null = null;
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (t.includes('-->')) {
      const [from, to] = t.split('-->');
      const start = cueTimeMs(from);
      const end = cueTimeMs((to ?? '').trim().split(/\s+/)[0] ?? '');
      open = start !== null && end !== null ? { text: '', start_ms: start, end_ms: end } : null;
      if (open) cues.push(open);
    } else if (!t) {
      open = null;
    } else if (open) {
      const text = t.replace(/<[^>]+>/g, '').trim();
      if (text) open.text = open.text ? `${open.text} ${text}` : text;
    }
  }
  return cues.filter((c) => c.text.length > 0 && c.end_ms >= c.start_ms);
}

/**
 * The actor's subtitle file: the spoken text, plus timed cues when the file
 * is WebVTT or SRT (cue level timing, not word level). Null when unreadable.
 */
export async function fetchApifySubtitles(url: string): Promise<{ text: string; cues: SubtitleCue[] } | null> {
  try {
    const res = await fetch(withApifyToken(url), { signal: AbortSignal.timeout(30000) });
    if (!res.ok) return null;
    const raw = await res.text();
    const text = subtitleToText(raw);
    return text ? { text, cues: parseSubtitleCues(raw) } : null;
  } catch {
    return null;
  }
}

/** WebVTT and SRT cues down to the spoken line. Plain transcripts pass through. */
function subtitleToText(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('<!') || trimmed.startsWith('<html')) return null;
  const timed = trimmed.startsWith('WEBVTT') || trimmed.includes('-->');
  if (!timed) return trimmed;
  const lines = trimmed.split(/\r?\n/).filter((line) => {
    const t = line.trim();
    if (!t || t === 'WEBVTT' || /^\d+$/.test(t)) return false;
    if (t.includes('-->') || /^\d{2}:\d{2}/.test(t)) return false;
    if (/^(NOTE|STYLE|Kind:|Language:)/.test(t)) return false;
    return true;
  });
  const text = lines
    .join(' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > 0 ? text : null;
}

async function fetchApifyTranscript(url: string): Promise<string | null> {
  const token = Deno.env.get('APIFY_API_TOKEN');
  let href = url;
  try {
    const parsed = new URL(url);
    if (token && /(^|\.)apify\.com$/i.test(parsed.hostname)) {
      parsed.searchParams.set('token', token);
      href = parsed.href;
    }
  } catch {
    return null;
  }
  try {
    const res = await fetch(href, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) return null;
    const text = (await res.text()).trim();
    return text.length > 0 ? subtitleToText(text) : null;
  } catch {
    return null;
  }
}

export type TimedTranscript = {
  transcript: string;
  /** Deepgram's words with punctuation, times in ms from the start of the media. */
  words: Array<{ w: string; s: number; e: number }>;
  duration_ms: number | null;
};

/** What the transcriber said: the words, or that it heard none, or that it never answered. */
export type TranscribeOutcome = {
  heard: TimedTranscript | null;
  /** True when the transcriber failed. Then the missing words say nothing about whether anyone speaks. */
  failed: boolean;
  /** Length of the audio it listened to, when it answered. */
  duration_ms: number | null;
};

/** Media too large to pass through this function to the transcriber. */
const MAX_INLINE_MEDIA_BYTES = 45 * 1024 * 1024;

async function deepgramOnce(mediaUrl: string, key: string, mediaHeaders?: Record<string, string>): Promise<TranscribeOutcome> {
  // A link only this visit can open is fetched here and its bytes sent on; any other is fetched by the transcriber.
  let body: BodyInit = JSON.stringify({ url: mediaUrl });
  let type = 'application/json';
  if (mediaHeaders) {
    const media = await fetch(mediaUrl, { headers: mediaHeaders, signal: AbortSignal.timeout(60000) });
    if (!media.ok) throw new Error(`media answered ${media.status}`);
    if (Number(media.headers.get('content-length') ?? 0) > MAX_INLINE_MEDIA_BYTES) {
      await media.body?.cancel().catch(() => undefined);
      throw new Error('media too large to pass on');
    }
    body = await media.arrayBuffer();
    type = media.headers.get('content-type') || 'video/mp4';
  }
  const res = await fetch(
    'https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Token ${key}`,
        'Content-Type': type,
      },
      body,
      signal: AbortSignal.timeout(90000),
    },
  );
  if (!res.ok) throw new Error(`Deepgram ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as {
    metadata?: { duration?: number };
    results?: {
      channels?: Array<{
        alternatives?: Array<{
          transcript?: string;
          words?: Array<{ word?: string; punctuated_word?: string; start?: number; end?: number }>;
        }>;
      }>;
    };
  };
  const duration = data.metadata?.duration;
  const duration_ms = typeof duration === 'number' && duration > 0 ? Math.round(duration * 1000) : null;
  const alt = data.results?.channels?.[0]?.alternatives?.[0];
  if (!alt?.transcript) return { heard: null, failed: false, duration_ms };
  const words: TimedTranscript['words'] = [];
  for (const item of alt.words ?? []) {
    const w = item.punctuated_word ?? item.word;
    if (!w || typeof item.start !== 'number' || typeof item.end !== 'number') continue;
    words.push({ w, s: Math.round(item.start * 1000), e: Math.round(item.end * 1000) });
  }
  return { heard: { transcript: alt.transcript, words, duration_ms }, failed: false, duration_ms };
}

/**
 * Deepgram on a remote media URL, keeping the word timestamps, tried twice.
 * Tells a transcriber that heard nothing apart from one that failed: only the
 * first is evidence that nobody speaks.
 */
export async function transcribeMedia(mediaUrl: string, mediaHeaders?: Record<string, string>): Promise<TranscribeOutcome> {
  const key = Deno.env.get('DEEPGRAM_API_KEY');
  if (!key) {
    console.warn('transcribe: DEEPGRAM_API_KEY not set');
    return { heard: null, failed: true, duration_ms: null };
  }
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await deepgramOnce(mediaUrl, key, mediaHeaders);
    } catch (e) {
      console.warn(`transcribe attempt ${attempt} failed:`, e instanceof Error ? e.message : e);
    }
  }
  return { heard: null, failed: true, duration_ms: null };
}

/** Deepgram on a remote media URL, keeping the word timestamps. Null when it cannot be transcribed. */
export async function transcribeTimed(mediaUrl: string): Promise<TimedTranscript | null> {
  return (await transcribeMedia(mediaUrl)).heard;
}

async function transcribe(mediaUrl: string, mediaHeaders?: Record<string, string>): Promise<string | null> {
  return (await transcribeMedia(mediaUrl, mediaHeaders)).heard?.transcript ?? null;
}

export async function ocrSlides(imageUrls: string[]): Promise<string[] | null> {
  try {
    const urls = imageUrls.slice(0, MAX_OCR_SLIDES);
    const system = `You transcribe the text on social media slideshow images. Answer with a single JSON object: {"slides": string[]}, one string per image in order. Each string is all readable overlay/design text on that slide, cleaned up. Use "" for a slide with no text.`;
    const raw = await askClaudeVision(system, urls, `Transcribe all ${urls.length} slides.`);
    const { slides } = parseClaudeJson<{ slides: string[] }>(raw);
    return Array.isArray(slides) ? slides.map((s) => String(s)) : null;
  } catch (e) {
    console.error('slide OCR failed:', e);
    return null;
  }
}

export type SocialHost = 'tiktok' | 'instagram';

/** tiktok, instagram, or null for any other host (or an unparseable URL). */
export function socialHost(url: string): SocialHost | null {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  if (/(^|\.)tiktok\.com$/.test(host)) return 'tiktok';
  if (/(^|\.)instagram\.com$/.test(host)) return 'instagram';
  return null;
}

export type ReadPost = {
  post: SourcePost;
  transcript: string | null;
  slideTexts: string[] | null;
};

/** What a read is doing now, for the Library's live steps. */
export type ReadPhase = 'transcribing' | 'reading_slides';

/**
 * Scrape, then transcribe a video or OCR a slideshow. Null when the post
 * cannot be read. onPhase hears when the scrape is done and the second half
 * starts.
 */
export async function readSocialPost(
  url: string,
  onPhase?: (phase: ReadPhase) => Promise<void> | void,
): Promise<ReadPost | null> {
  const host = socialHost(url);
  if (!host) return null;
  const post = host === 'tiktok' ? await scrapeTikTok(url) : await scrapeInstagram(url);
  if (!post) return null;
  await Promise.resolve(onPhase?.(post.format === 'video' ? 'transcribing' : 'reading_slides')).catch(() => undefined);
  let transcript: string | null = null;
  let slideTexts: string[] | null = null;
  if (post.format === 'video') {
    if (post.transcript_url) transcript = await fetchApifyTranscript(post.transcript_url);
    if (!transcript && post.media_url) transcript = await transcribe(post.media_url, post.media_headers);
  } else {
    slideTexts = await ocrSlides(post.image_urls);
  }
  return { post, transcript, slideTexts };
}
