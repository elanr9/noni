// The company's campaign, edited on the page creators read. The screen is
// that page, drawn from the same parts: tap the company, the pay or the
// requirements and a sheet opens with only that part's fields. The page
// behind redraws as they type. Colour, niches and the agreement are behind
// the button at the top. One Save.
import { useState, type ReactNode } from 'react';
import { ScrollView, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { BRAND_COLORS, NICHES, PAY_FLOORS, PLATFORMS, campaignLinks, coverColor, monthRangeLabel, postDays, siteAddress, socialHandle, type CampaignTerms, type Listing } from '../../lib/marketplace';
import { addDays, dayLabel, type TermLine, type TermsPreview, type TermsStatus } from '../../lib/agreement-updates';
import type { ListingPatch } from '../../lib/marketplace-api';
import { color, editor, num, radius, shadow, space, text } from '../../theme/v2';
import { Avatar, Button, Chip, Icon, IconButton, Press, Screen, Sheet, Toggle, tap } from '../v2';
import { DAY_LETTERS, DAY_NAMES, fmt } from '../../lib/v2-format';
import { FORMAT_PICKS, isFormatLink, type TopPost } from '../../lib/inspiration';
import { resolveVideoLink } from '../../lib/video-thumb';
import { VideoTile } from '../creator/v2/profile/VideoTile';
import { PostFrame } from '../admin/v2/posts/PostFrame';
import { brandAccent } from './creator/BrandButton';
import { CampaignHead, PayCard, Requirements } from './creator/CampaignPage';
import { Pills } from './parts';

export type { ListingPatch };
/** The part of the campaign being edited. */
export type EditorPart = 'company' | 'pay' | 'requirements' | 'more' | 'review' | 'ask' | 'signing';

export interface ListingEditorProps {
  listing: Listing;
  companyName: string;
  logoPath?: string | null;
  /** The sheet it opens on (dev preview). */
  startPart?: EditorPart;
  onSave: (patch: ListingPatch) => Promise<void>;
  /** Saves the winning post to copy for each post of the day, by assignment id ('' is any). Without it, or before the server knows formats, the choice is not offered. */
  onFormats?: (formats: string[]) => Promise<void>;
  /** The campaign's top performing videos, best first: what a post of the day can be pinned to. Unpinned posts get them in order. */
  winners?: TopPost[];
  /** What saving would change for creators already signed. Without it a save goes straight through. */
  onPreview?: (patch: ListingPatch) => Promise<TermsPreview>;
  /** Where the newest change of terms stands: who signed the new agreement, who has not. */
  status?: TermsStatus | null;
  /** Pushes everyone who has not signed; resolves with how many were sent. */
  onRemind?: (changeId: string) => Promise<number>;
  /** Asks Noni for pay the editor does not offer. */
  onAsk?: (body: string) => Promise<void>;
  /** The review step as it opens (dev preview). */
  startPreview?: TermsPreview;
  onBack: () => void;
}

/** The winning formats sheet: two rows of three. */
const WIN_H = 150;
const WIN_PAGE = 6;
const NO_WINNERS: TopPost[] = [];
/** How many winning formats a manager can pick to lead a creator's Home. */
const PICKS = FORMAT_PICKS;

const digits = (v: string) => v.replace(/[^0-9]/g, '');
/** Digits with at most one point and two decimals. */
const dollars = (v: string) => {
  const [whole = '', ...rest] = v.replace(/[^0-9.]/g, '').split('.');
  return rest.length > 0 ? `${whole.slice(0, 5)}.${rest.join('').slice(0, 2)}` : whole.slice(0, 5);
};
const fromCents = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));
const toCents = (v: string, floor = 0) => Math.max(floor, Math.round((Number(v) || 0) * 100));

export function ListingEditor({ listing, companyName, logoPath, startPart, onSave, onFormats, winners = NO_WINNERS, onPreview, status, onRemind, onAsk, startPreview, onBack }: ListingEditorProps) {
  const [part, setPart] = useState<EditorPart | null>(startPart ?? null);
  const [title, setTitle] = useState(listing.title);
  const [tagline, setTagline] = useState(listing.tagline ?? '');
  const [requirements, setRequirements] = useState(listing.requirements ?? '');
  const [website, setWebsite] = useState(listing.website ?? '');
  const [tiktok, setTiktok] = useState(listing.tiktok ?? '');
  const [instagram, setInstagram] = useState(listing.instagram ?? '');
  const [niches, setNiches] = useState<string[]>(listing.niches);
  const [platforms, setPlatforms] = useState<string[]>(listing.platforms);
  const [brand, setBrand] = useState<string | null>(listing.brand_color ? coverColor(listing.brand_color) : null);
  const [dayMin, setDayMin] = useState(listing.posts_per_day_min);
  const [dayMax, setDayMax] = useState(Math.max(listing.posts_per_day_min, listing.posts_per_day_max));
  const [days, setDays] = useState<number[]>(() => postDays(listing));
  // The videos the manager picked to lead Winning formats on a creator's Home; '' leaves that place to the top performers.
  const [formats, setFormats] = useState<string[]>(() => (listing.post_formats ?? []).slice());
  // Offered from the first day: a campaign with no posts yet pins reference videos by their links.
  const canFormat = !!onFormats && Array.isArray(listing.post_formats);
  const [linkDraft, setLinkDraft] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [picking, setPicking] = useState<number | null>(null);
  const [winPage, setWinPage] = useState(0);
  const winPages = Math.max(1, Math.ceil(winners.length / WIN_PAGE));
  const winAt = Math.min(winPage, winPages - 1);
  const pin = (id: string) => {
    const i = picking;
    if (i === null) return;
    setFormats((all) => Array.from({ length: PICKS }, (_, k) => (k === i ? id : (all[k] ?? ''))));
    setPicking(null);
    setLinkDraft('');
    setLinkError(null);
  };
  /** A pasted link becomes the video it points at, share links included; only TikTok and Instagram posts are taken. */
  const pinLink = async () => {
    if (linking || !linkDraft.trim()) return;
    setLinking(true);
    setLinkError(null);
    const link = await resolveVideoLink(linkDraft).catch(() => null);
    setLinking(false);
    if (!link || !/^https:\/\/((www|vm|vt|m)\.)?(tiktok|instagram)\.com\//i.test(link)) {
      setLinkError('Paste a link to a TikTok or Instagram video');
      return;
    }
    pin(link);
  };
  const [spots, setSpots] = useState(listing.spots != null ? String(listing.spots) : '');
  const [startDays, setStartDays] = useState(String(listing.start_days));
  const [minAge, setMinAge] = useState(String(listing.min_age));
  const [video, setVideo] = useState(fromCents(listing.video_post_cents));
  const [slideshow, setSlideshow] = useState(fromCents(listing.static_post_cents));
  const [minViews, setMinViews] = useState(String(listing.min_views));
  const [perK, setPerK] = useState(fromCents(listing.cents_per_1k_views));
  const [cap, setCap] = useState(fromCents(listing.view_pay_cap_cents));
  const [contractTitle, setContractTitle] = useState(listing.contract_title);
  const [extra, setExtra] = useState(listing.extra_terms ?? '');
  const [open, setOpen] = useState(listing.status === 'open');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Changed terms go to creators already signed as a new agreement: what moves and the day it starts are confirmed first.
  const [preview, setPreview] = useState<TermsPreview | null>(startPreview ?? null);
  const [startsOn, setStartsOn] = useState(startPreview?.starts_on ?? '');
  const [ask, setAsk] = useState('');
  const [asked, setAsked] = useState(status?.request?.status === 'open');
  const [reminded, setReminded] = useState(false);
  // Pay Noni set under the usual floors is Noni's to change.
  const byNoni = listing.terms_by_noni === true;
  // A number Noni set under a floor is not lifted back to it by a save.
  const floor = {
    video_post_cents: Math.min(PAY_FLOORS.video_post_cents, listing.video_post_cents),
    static_post_cents: Math.min(PAY_FLOORS.static_post_cents, listing.static_post_cents),
    cents_per_1k_views: Math.min(PAY_FLOORS.cents_per_1k_views, listing.cents_per_1k_views),
  };

  const toggle = (list: string[], set: (v: string[]) => void) => (k: string) => set(list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);

  const terms: CampaignTerms = {
    posts_per_day_min: dayMin,
    posts_per_day_max: dayMax,
    post_days: days,
    video_post_cents: toCents(video, floor.video_post_cents),
    static_post_cents: toCents(slideshow, floor.static_post_cents),
    cents_per_1k_views: toCents(perK, floor.cents_per_1k_views),
    view_pay_cap_cents: toCents(cap),
    min_views: Number(minViews) || 0,
  };
  const spotCount = spots ? Math.max(1, Number(spots)) : null;
  const firstPostDays = Math.min(60, Number(startDays) || 0);
  const age = Math.max(18, Number(minAge) || 18);
  const accent = brandAccent(brand);
  const links = campaignLinks({ company_website: website, company_tiktok: tiktok, company_instagram: instagram });

  const patch = (): ListingPatch => ({
    ...terms,
    title: title.trim() || companyName,
    tagline: tagline.trim(),
    requirements: requirements.trim(),
    // The server keeps a bare address and bare handles; a pasted profile link is fine.
    website: website.trim(),
    tiktok: tiktok.trim(),
    instagram: instagram.trim(),
    niches,
    platforms,
    ...(brand ? { brand_color: brand } : {}),
    spots: spotCount,
    start_days: firstPostDays,
    min_age: age,
    contract_title: contractTitle.trim(),
    // The standard terms are fixed (migration 187); the company adds its own section under them.
    extra_terms: extra.trim(),
    status: open ? 'open' : listing.status === 'open' ? 'paused' : listing.status,
  });

  const send = async (termsStart?: string) => {
    setBusy(true);
    setError(null);
    try {
      // Formats are not terms: they save on their own and nobody signs again.
      const asked = Array.from({ length: PICKS }, (_, i) => formats[i] ?? '');
      const before = Array.from({ length: PICKS }, (_, i) => listing.post_formats?.[i] ?? '');
      if (canFormat && onFormats && asked.join('|') !== before.join('|')) await onFormats(asked.some(Boolean) ? asked : []);
      await onSave(termsStart ? { ...patch(), terms_start: termsStart } : patch());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (busy) return;
    if (onPreview) {
      setBusy(true);
      setError(null);
      try {
        const p = await onPreview(patch());
        // Terms moved and creators have signed the old ones: confirm what they are sent and when it starts.
        if (p.lines.length > 0 && p.creators > 0) {
          setPreview(p);
          setStartsOn(p.starts_on);
          setPart('review');
          setBusy(false);
          return;
        }
      } catch {
        // An older server has no preview: the save itself still applies the notice rules.
      }
      setBusy(false);
    }
    await send();
  };

  const sendAsk = async () => {
    if (busy || !onAsk || ask.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      await onAsk(ask.trim());
      setAsked(true);
      setPart(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const signing = status?.change && status.creators.length > 0 ? status : null;
  const signedCount = signing ? signing.creators.filter((c) => c.status === 'signed').length : 0;
  const unsigned = signing ? signing.creators.length - signedCount : 0;

  const close = () => setPart(null);
  const done = <Button label="Done" onPress={close} />;

  return (
    <Screen
      back={onBack}
      title="Your campaign"
      right={<IconButton name="tune" label="Color, niches and agreement" onPress={() => setPart('more')} />}
      footer={<Button label={busy ? 'Saving' : 'Save'} disabled={busy} onPress={save} />}
    >
      <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical={false} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space.screen, paddingBottom: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', height: 44, marginBottom: 10 }}>
          <Text style={[text.row, { flex: 1 }]}>Open to creators</Text>
          {/* A change of terms still being signed: how far along, and who is left. */}
          {signing && unsigned > 0 ? (
            <Press accessibilityRole="button" accessibilityLabel={`New agreement, ${signedCount} of ${signing.creators.length} signed`} onPress={() => setPart('signing')} hitSlop={6} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, marginRight: 10, borderRadius: radius.pill, backgroundColor: color.card, ...shadow.card }}>
              <Icon name="edit_note" size={18} color={accent} />
              <Text style={{ fontSize: 14, fontWeight: '700', color: color.ink, fontVariant: ['tabular-nums'] }}>{signedCount} of {signing.creators.length} signed</Text>
            </Press>
          ) : null}
          <Toggle
            on={open}
            onChange={(v) => {
              setOpen(v);
              setError(null);
            }}
            accessibilityLabel="Open to creators"
          />
        </View>

        <Editable label="Edit company" onPress={() => setPart('company')} plain style={{ marginBottom: 16 }}>
          <CampaignHead
            name={companyName}
            logoPath={logoPath ?? null}
            brandColor={brand}
            companyId={listing.company_id}
            line={tagline.trim() || 'Add one line about you'}
            links={links}
            accent={accent}
            style={{ paddingRight: 40 }}
          />
        </Editable>

        <Editable label="Edit pay" onPress={() => setPart('pay')} low style={{ flexGrow: 1 }}>
          <PayCard terms={terms} accent={accent} chartHeight={120} style={{ flexGrow: 1, marginBottom: 0 }} />
        </Editable>

        <Editable label="Edit requirements" onPress={() => setPart('requirements')}>
          <Requirements requirements={requirements} terms={terms} startDays={firstPostDays} minAge={age} platforms={platforms} spots={spotCount ? `${spotCount} wanted` : null} accent={accent} style={{ marginBottom: 0 }} />
        </Editable>

        {error ? <Text style={[text.body, { color: color.pink, marginBottom: 12 }]}>{error}</Text> : null}
      </ScrollView>

      <Sheet open={part === 'company'} onClose={close} title="Company" footer={done}>
        <Line label="One line about you" value={tagline} onChange={setTagline} maxLength={140} multiline autoFocus />
        <Line label="Website" value={website} onChange={setWebsite} onBlur={() => setWebsite((v) => siteAddress(v) ?? v.trim())} keyboardType="url" plainText maxLength={200} />
        <Line label="TikTok" prefix="@" value={tiktok} onChange={(v) => setTiktok(v.replace(/^@+/, '').replace(/\s/g, '').slice(0, 120))} onBlur={() => setTiktok((v) => socialHandle(v) ?? '')} plainText />
        <Line label="Instagram" prefix="@" value={instagram} onChange={(v) => setInstagram(v.replace(/^@+/, '').replace(/\s/g, '').slice(0, 120))} onBlur={() => setInstagram((v) => socialHandle(v) ?? '')} plainText />
        <Line label="Campaign name" value={title} onChange={setTitle} maxLength={80} last />
      </Sheet>

      <Sheet open={picking !== null} onClose={() => setPicking(null)} title="Winning format" footer={<Button variant="quiet" label={winners.length > 0 ? 'Auto' : 'Clear'} onPress={() => pin('')} />}>
        <View style={{ gap: 8 }}>
          {/* Any TikTok or Instagram video, this campaign's or not. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, paddingLeft: 14, paddingRight: 5, borderRadius: radius.pill, backgroundColor: color.grey1 }}>
            <Icon name="link" size={18} color={color.grey4} />
            <TextInput
              value={linkDraft}
              onChangeText={(v) => {
                setLinkDraft(v);
                setLinkError(null);
              }}
              onSubmitEditing={() => void pinLink()}
              placeholder="Paste a TikTok or Instagram link"
              placeholderTextColor={color.grey3}
              accessibilityLabel="Link to a TikTok or Instagram video"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="done"
              style={{ flex: 1, minWidth: 0, height: 48, padding: 0, margin: 0, fontSize: 15, fontWeight: '600', color: color.ink }}
            />
            <Press accessibilityRole="button" accessibilityLabel="Add link" disabled={linking || !linkDraft.trim()} onPress={() => void pinLink()} style={{ height: 38, paddingHorizontal: 16, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center', opacity: linking || !linkDraft.trim() ? 0.4 : 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: color.white }}>{linking ? 'Adding' : 'Add'}</Text>
            </Press>
          </View>
          {linkError ? <Text style={[text.meta, { color: color.pink }]}>{linkError}</Text> : null}
          {(winners.length > 0 ? [0, 1] : []).map((row) => (
            <View key={row} style={{ flexDirection: 'row', gap: 8, height: WIN_H }}>
              {[0, 1, 2].map((c) => {
                const w = winners[winAt * WIN_PAGE + row * 3 + c];
                if (!w) return <View key={c} style={{ flex: 1 }} />;
                const on = picking !== null && formats[picking] === w.post.assignmentId;
                return (
                  <Press key={w.post.id} accessibilityRole="button" accessibilityLabel={`${w.post.title}, ${fmt(w.views)} views`} accessibilityState={{ selected: on }} onPress={() => pin(w.post.assignmentId ?? '')} style={{ flex: 1, height: WIN_H, borderRadius: 14, overflow: 'hidden', borderWidth: on ? 3 : 0, borderColor: color.blue }}>
                    <PostFrame post={w.post} width="100%" height={WIN_H} radius={0} />
                    <View style={{ position: 'absolute', left: 6, bottom: 6, flexDirection: 'row', alignItems: 'center', gap: 2, height: 22, paddingLeft: 4, paddingRight: 8, borderRadius: radius.pill, backgroundColor: editor.k55 }}>
                      <Icon name="play_arrow" size={15} color={color.white} />
                      <Text style={{ fontSize: 12, lineHeight: 16, fontWeight: '700', color: color.white }}>{fmt(w.views)}</Text>
                    </View>
                  </Press>
                );
              })}
            </View>
          ))}
          {winPages > 1 ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
              <Press accessibilityRole="button" accessibilityLabel="Posts before" disabled={winAt === 0} haptic={false} hitSlop={8} onPress={() => setWinPage(winAt - 1)} style={{ width: 28, height: 28, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: color.blueTint, opacity: winAt === 0 ? 0.35 : 1 }}>
                <Icon name="chevron_left" size={18} color={color.blueDeep} />
              </Press>
              <Text style={num.sm}>{`${winAt + 1} / ${winPages}`}</Text>
              <Press accessibilityRole="button" accessibilityLabel="More posts" disabled={winAt === winPages - 1} haptic={false} hitSlop={8} onPress={() => setWinPage(winAt + 1)} style={{ width: 28, height: 28, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: color.blueTint, opacity: winAt === winPages - 1 ? 0.35 : 1 }}>
                <Icon name="chevron_right" size={18} color={color.blueDeep} />
              </Press>
            </View>
          ) : null}
        </View>
      </Sheet>

      <Sheet open={part === 'pay' && picking === null} onClose={close} title={`${monthRangeLabel(terms)}/month`} footer={done}>
        <Group label="Posts a day">
          <Stepper
            label="From"
            value={dayMin}
            onChange={(v) => {
              setDayMin(v);
              if (v > dayMax) setDayMax(v);
            }}
          />
          <Stepper
            label="To"
            value={dayMax}
            onChange={(v) => {
              setDayMax(v);
              if (v < dayMin) setDayMin(v);
            }}
          />
        </Group>
        <Group label="On">
          {DAY_LETTERS.map((letter, d) => {
            const on = days.includes(d);
            return (
              <Press
                key={d}
                accessibilityRole="button"
                accessibilityLabel={DAY_NAMES[d]}
                accessibilityState={{ selected: on }}
                // The last day stays on: a campaign posts on at least one.
                onPress={() => setDays((cur) => (cur.includes(d) ? (cur.length > 1 ? cur.filter((x) => x !== d) : cur) : [...cur, d].sort((a, b) => a - b)))}
                style={{ flex: 1, height: 44, borderRadius: radius.option, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? color.blue : color.grey1 }}
              >
                <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: on ? color.white : color.grey4 }}>{letter}</Text>
              </Press>
            );
          })}
        </Group>
        {canFormat ? (
          <View style={{ marginBottom: 16 }}>
            <Text style={[text.meta, { marginBottom: 8 }]}>Winning formats</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {Array.from({ length: PICKS }, (_, i) => {
                const entry = formats[i] ?? '';
                const link = isFormatLink(entry) ? entry : null;
                const won = link ? undefined : winners.find((w) => w.post.assignmentId === entry);
                return (
                  <Press key={i} accessibilityRole="button" accessibilityLabel={`Winning format ${i + 1}, ${link ? 'a linked video' : won ? won.post.title : winners.length > 0 ? 'top performer, automatic' : 'empty'}. Change`} onPress={() => { setWinPage(0); setPicking(i); }} style={{ flex: 1, maxWidth: 64, height: 88, borderRadius: radius.option, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: color.grey1 }}>
                    {link ? (
                      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row' }}>
                        <VideoTile url={link} ratio={64 / 88} />
                      </View>
                    ) : won ? (
                      <PostFrame post={won.post} width="100%" height={88} radius={0} style={{ position: 'absolute', top: 0, left: 0 }} />
                    ) : winners.length > 0 ? (
                      <Text style={{ fontSize: 13, lineHeight: 17, fontWeight: '700', color: color.grey4 }}>Auto</Text>
                    ) : (
                      <Icon name="add" size={22} color={color.grey4} />
                    )}
                    <View style={{ position: 'absolute', top: 5, left: 5, minWidth: 20, height: 20, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: won || link ? color.white : color.card }}>
                      <Text style={{ fontSize: 11, lineHeight: 14, fontWeight: '800', color: color.ink }}>{i + 1}</Text>
                    </View>
                  </Press>
                );
              })}
            </View>
          </View>
        ) : null}
        {byNoni ? null : (
          <>
            <View style={{ flexDirection: 'row', gap: 16 }}>
              <Amount label="A video" value={video} onChange={setVideo} floorCents={floor.video_post_cents} />
              <Amount label="A slideshow" value={slideshow} onChange={setSlideshow} floorCents={floor.static_post_cents} />
            </View>
            <View style={{ flexDirection: 'row', gap: 16 }}>
              <Amount label="Per 1,000 views" value={perK} onChange={setPerK} floorCents={floor.cents_per_1k_views} />
              <Amount label="View pay cap a post" value={cap} onChange={setCap} floorCents={0} />
            </View>
            <Line label="Views before a post is paid" value={minViews} onChange={(v) => setMinViews(digits(v).slice(0, 7))} onBlur={() => setMinViews((v) => String(Number(v) || 0))} keyboardType="number-pad" last={!onAsk} />
          </>
        )}
        {onAsk ? (
          <Press accessibilityRole="button" accessibilityLabel="Ask Noni to change pay" onPress={() => setPart('ask')} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, paddingHorizontal: 14, borderRadius: radius.option, backgroundColor: color.grey1 }}>
            <Icon name={asked ? 'check_circle' : 'chat_bubble'} size={20} color={asked ? color.green : color.ink} />
            <Text style={[text.row, { flex: 1 }]}>{asked ? 'Asked Noni' : byNoni ? 'Ask Noni to change pay' : 'Ask Noni for other pay'}</Text>
            <Icon name="chevron_right" size={22} color={color.grey3} />
          </Press>
        ) : null}
      </Sheet>

      {/* Terms moved and creators already signed the old ones: what they are sent, and the day it starts. */}
      <Sheet
        open={part === 'review' && preview !== null}
        onClose={close}
        title="Send new agreement"
        footer={<Button label={busy ? 'Sending' : 'Send'} disabled={busy} onPress={() => void send(startsOn)} />}
      >
        {preview ? (
          <>
            <View style={{ marginBottom: 16 }}>
              {preview.lines.map((line, i) => (
                <ChangeLine key={line.key} line={line} last={i === preview.lines.length - 1} />
              ))}
            </View>
            <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 14, paddingRight: 8, marginBottom: 12, backgroundColor: color.grey1, borderRadius: radius.option }}>
              <Text style={[text.row, { flex: 1 }]}>Starts</Text>
              <StepButton icon="remove" label="A day sooner" disabled={startsOn <= preview.min_start} onPress={() => setStartsOn((d) => (d > preview.min_start ? addDays(d, -1) : d))} />
              <Text style={[num.sm, { width: 64, textAlign: 'center' }]}>{dayLabel(startsOn)}</Text>
              <StepButton icon="add" label="A day later" disabled={startsOn >= preview.max_start} onPress={() => setStartsOn((d) => (d < preview.max_start ? addDays(d, 1) : d))} />
            </View>
            <Text style={[text.meta, { fontVariant: ['tabular-nums'] }]}>
              {preview.creators === 1 ? '1 creator signs' : `${preview.creators} creators sign`} before {dayLabel(startsOn > addDays(preview.today, 7) ? startsOn : addDays(preview.today, 7))}
            </Text>
            {error ? <Text style={[text.body, { color: color.pink, marginTop: 10 }]}>{error}</Text> : null}
          </>
        ) : null}
      </Sheet>

      <Sheet open={part === 'ask'} onClose={close} title="Ask Noni" footer={<Button label={busy ? 'Sending' : 'Send'} disabled={busy || ask.trim().length < 2} onPress={() => void sendAsk()} />}>
        <Line label="How you want to pay creators" value={ask} onChange={(v) => setAsk(v.slice(0, 2000))} multiline tall autoFocus last />
        {error ? <Text style={[text.body, { color: color.pink, marginTop: 10 }]}>{error}</Text> : null}
      </Sheet>

      <Sheet
        open={part === 'signing' && signing !== null}
        onClose={close}
        title={signing?.change ? `Starts ${dayLabel(signing.change.starts_on)}` : undefined}
        footer={
          onRemind && signing?.change && unsigned > 0 ? (
            <Button
              label={reminded ? 'Reminded' : 'Remind'}
              disabled={reminded || busy}
              onPress={() => {
                const id = signing.change?.id;
                if (!id) return;
                setBusy(true);
                void onRemind(id)
                  .then(() => setReminded(true))
                  .catch(() => undefined)
                  .finally(() => setBusy(false));
              }}
            />
          ) : (
            done
          )
        }
      >
        {(signing?.creators ?? []).slice(0, 8).map((c) => (
          <View key={c.update_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: 52 }}>
            <Avatar name={c.name} size={36} />
            <Text numberOfLines={1} style={[text.row, { flex: 1 }]}>{c.name}</Text>
            <Chip small style={{ alignSelf: 'center' }} tone={c.status === 'signed' ? 'green' : c.status === 'overdue' ? 'pink' : 'amber'} label={c.status === 'signed' ? 'Signed' : c.status === 'overdue' ? 'Late' : 'Waiting'} />
          </View>
        ))}
        {signing && signing.creators.length > 8 ? <Text style={text.meta}>{signing.creators.length - 8} more</Text> : null}
      </Sheet>

      <Sheet open={part === 'requirements'} onClose={close} title="Requirements" footer={done}>
        <Line label="Who you want, one per line" value={requirements} onChange={(v) => setRequirements(v.slice(0, 1000))} multiline tall autoFocus />
        <View style={{ flexDirection: 'row', gap: 16 }}>
          <Line label="Days to first post" value={startDays} onChange={(v) => setStartDays(digits(v).slice(0, 2))} keyboardType="number-pad" style={{ flex: 1 }} />
          <Line label="Minimum age" value={minAge} onChange={(v) => setMinAge(digits(v).slice(0, 2))} onBlur={() => setMinAge(String(age))} keyboardType="number-pad" style={{ flex: 1 }} />
        </View>
        <Line label="Creators wanted" value={spots} onChange={(v) => setSpots(digits(v).slice(0, 4))} keyboardType="number-pad" placeholder="No limit" />
        <Text style={[text.meta, { marginBottom: 8 }]}>Where they post</Text>
        <Pills onWhite options={PLATFORMS} value={platforms} onToggle={toggle(platforms, setPlatforms)} style={{ marginBottom: 4 }} />
      </Sheet>

      <Sheet open={part === 'more'} onClose={close} title="More" footer={done}>
        <Text style={[text.meta, { marginBottom: 10 }]}>Color</Text>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 20 }}>
          {BRAND_COLORS.map((hex) => {
            const on = brand === hex;
            return (
              <Press key={hex} onPress={() => setBrand(hex)} haptic={!on} hitSlop={3} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`Color ${hex}`} style={{ width: 34, height: 34, borderRadius: radius.pill, backgroundColor: hex, alignItems: 'center', justifyContent: 'center' }}>
                {on ? (
                  <Animated.View entering={FadeIn.duration(180)}>
                    <Icon name="check" size={20} weight={700} color={color.white} />
                  </Animated.View>
                ) : null}
              </Press>
            );
          })}
        </View>
        <Text style={[text.meta, { marginBottom: 10 }]}>Niches</Text>
        <Pills onWhite options={NICHES} value={niches} onToggle={toggle(niches, setNiches)} style={{ marginBottom: 20 }} />
        <Line label="Agreement title" value={contractTitle} onChange={setContractTitle} maxLength={80} />
        <Line label="Your extra terms" value={extra} onChange={(v) => setExtra(v.slice(0, 4000))} multiline tall />
        <Text accessibilityLabel="Agreement" style={{ fontSize: 14, lineHeight: 20, color: color.grey4 }}>
          {listing.contract_body}
        </Text>
      </Sheet>
    </Screen>
  );
}

/** One term that moved: what it was, struck through, and what it becomes. */
function ChangeLine({ line, last }: { line: TermLine; last: boolean }) {
  return (
    <View accessibilityLabel={`${line.label}, ${line.from ?? ''} to ${line.to ?? ''}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, borderBottomWidth: last ? 0 : 1, borderBottomColor: color.grey2 }}>
      <Text numberOfLines={1} style={[text.row, { flex: 1 }]}>{line.label}</Text>
      {line.from ? (
        <>
          <Text numberOfLines={1} style={[num.sm, { fontWeight: '600', color: color.grey3, textDecorationLine: 'line-through' }]}>{line.from}</Text>
          <Icon name="arrow_forward" size={16} color={color.grey3} />
        </>
      ) : null}
      <Text numberOfLines={1} style={num.sm}>{line.to}</Text>
    </View>
  );
}

/** A part of the page that opens its fields on tap, marked with a pencil in the corner. */
function Editable({ label, onPress, plain, low, style, children }: { label: string; onPress: () => void; /** Not a card: the pencil sits on the page. */ plain?: boolean; /** Pencil in the bottom corner, clear of a big number at the top. */ low?: boolean; style?: object; children: ReactNode }) {
  return (
    <Press onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={[{ marginBottom: space.cardGap }, style]}>
      <View pointerEvents="none" style={{ flexGrow: 1 }}>
        {children}
      </View>
      <View pointerEvents="none" style={{ position: 'absolute', ...(low ? { bottom: 14 } : { top: plain ? 0 : 12 }), right: plain ? 0 : 12, width: 32, height: 32, borderRadius: radius.pill, backgroundColor: plain ? color.card : color.grey1, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="edit" size={16} color={color.ink} />
      </View>
    </Press>
  );
}

/** One field in a sheet: a small label, the text, and a hairline under it. No box. */
function Line({
  label,
  value,
  onChange,
  onBlur,
  prefix,
  placeholder,
  keyboardType,
  maxLength,
  multiline,
  tall,
  plainText,
  autoFocus,
  last,
  style,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  prefix?: string;
  placeholder?: string;
  keyboardType?: KeyboardTypeOptions;
  maxLength?: number;
  multiline?: boolean;
  /** A few lines of room from the start. */
  tall?: boolean;
  /** Handles and addresses: no capitals, no autocorrect. */
  plainText?: boolean;
  autoFocus?: boolean;
  last?: boolean;
  style?: object;
}) {
  return (
    <View style={[{ marginBottom: last ? 4 : 16, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: color.grey2 }, style]}>
      <Text style={[text.meta, { marginBottom: 4 }]}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 2 }}>
        {prefix ? <Text style={{ fontSize: 17, lineHeight: 24, color: color.grey4 }}>{prefix}</Text> : null}
        <TextInput
          value={value}
          onChangeText={onChange}
          onBlur={onBlur}
          placeholder={placeholder}
          placeholderTextColor={color.grey3}
          keyboardType={keyboardType}
          maxLength={maxLength}
          multiline={multiline}
          autoFocus={autoFocus}
          autoCapitalize={plainText ? 'none' : undefined}
          autoCorrect={plainText ? false : undefined}
          accessibilityLabel={label}
          style={{ flex: 1, padding: 0, margin: 0, fontSize: 17, lineHeight: 24, fontWeight: '500', color: color.ink, minHeight: tall ? 96 : 24, textAlignVertical: 'top', fontVariant: ['tabular-nums'] }}
        />
      </View>
    </View>
  );
}

/** A dollar amount; leaving the field lifts it to the floor. */
function Amount({ label, value, onChange, floorCents }: { label: string; value: string; onChange: (v: string) => void; floorCents: number }) {
  return (
    <Line
      label={label}
      prefix="$"
      value={value}
      onChange={(v) => onChange(dollars(v))}
      onBlur={() => {
        const cents = toCents(value, floorCents);
        if (cents !== Math.round((Number(value) || 0) * 100)) tap();
        onChange(fromCents(cents));
      }}
      keyboardType="decimal-pad"
      style={{ flex: 1 }}
    />
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={[text.meta, { marginBottom: 8 }]}>{label}</Text>
      <View style={{ flexDirection: 'row', gap: label === 'On' ? 6 : 12 }}>{children}</View>
    </View>
  );
}

/** 1 to 7, one tap at a time. */
function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const step = (by: number) => {
    const next = Math.min(7, Math.max(1, value + by));
    if (next !== value) onChange(next);
  };
  return (
    <View style={{ flex: 1, height: 52, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 14, paddingRight: 8, backgroundColor: color.grey1, borderRadius: radius.option }}>
      <Text style={[text.meta, { flex: 1 }]}>{label}</Text>
      <StepButton icon="remove" label={`${label}, one less`} disabled={value <= 1} onPress={() => step(-1)} />
      <Text style={[num.sm, { width: 22, textAlign: 'center' }]}>{value}</Text>
      <StepButton icon="add" label={`${label}, one more`} disabled={value >= 7} onPress={() => step(1)} />
    </View>
  );
}

function StepButton({ icon, label, disabled, onPress }: { icon: 'add' | 'remove'; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Press onPress={onPress} disabled={disabled} hitSlop={4} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} style={{ width: 34, height: 34, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1, ...shadow.card }}>
      <Icon name={icon} size={20} weight={700} color={color.ink} />
    </Press>
  );
}
