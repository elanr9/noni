// A creator's profile: what brands see, sort and filter on. The web sign up
// chat fills most of it; here (and on the website at /profile) the creator
// changes anything. Five tabs, opened on the first one with something left to
// fill in. Every change saves itself a moment after the last keystroke.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View, type TextInputInstance } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withSequence, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  COUNTRIES,
  GENDERS,
  MAX_LANGUAGES,
  MAX_NICHES,
  MAX_VIDEOS,
  NICHES,
  ageFromBirthYear,
  birthYearFromAge,
  type CreatorResume,
  type Gender,
  type PortfolioLink,
} from '../../lib/marketplace';
import { isVideoLink } from '../../lib/video-thumb';
import { color, radius, shadow, space, text } from '../../theme/v2';
import { VideoTile, YOUTUBE_RED } from '../creator/v2/profile/VideoTile';
import { PlatformBadge } from '../creator/v2/setup/PlatformBadge';
import { Field, Icon, Press, Screen, Toggle, tap } from '../v2';
import { LanguagePicker } from './LanguagePicker';
import { Pills } from './parts';

export type ResumePatch = Partial<Omit<CreatorResume, 'user_id'>>;
export type Tab = 'you' | 'languages' | 'interests' | 'socials' | 'videos';

export interface ResumeEditorProps {
  resume: CreatorResume | null;
  onSave: (patch: ResumePatch) => Promise<void>;
  /** Pushed screen with a back arrow. Without it the screen is a tab root. */
  onBack?: () => void;
  /** The tab it opens on; the first one with something left to fill in when not given. */
  startTab?: Tab;
  /** No longer shown: the profile screen carries the name and photo. */
  name?: string | null;
  photo?: string | null;
}

export type Draft = {
  age: string;
  gender: Gender | null;
  country: string;
  otherCountry: string;
  city: string;
  languages: string[];
  niches: string[];
  tiktok: string;
  tiktokF: string;
  instagram: string;
  instagramF: string;
  youtube: string;
  youtubeF: string;
  videos: string[];
  listed: boolean;
};

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const TABS: { key: Tab; label: string }[] = [
  { key: 'you', label: 'You' },
  { key: 'languages', label: 'Languages' },
  { key: 'interests', label: 'Interests' },
  { key: 'socials', label: 'Socials' },
  { key: 'videos', label: 'Videos' },
];

const MIN_AGE = 18;
const MAX_AGE = 100;

const digits = (v: string) => v.replace(/[^0-9]/g, '');
const num = (v: string) => (v ? Number(v) : null);
const grouped = (v: string) => (v ? Number(v).toLocaleString('en-US') : '');

/** A handle as the platforms write it: no @, no spaces, and the name out of a pasted profile link. */
export function cleanHandle(v: string): string {
  const link = v.match(/(?:tiktok\.com|instagram\.com|youtube\.com)\/@?([A-Za-z0-9._-]+)/i);
  return (link ? link[1] : v).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 40);
}

function ageBadOf(d: Pick<Draft, 'age'>): boolean {
  const a = num(d.age);
  return a !== null && (a < MIN_AGE || a > MAX_AGE);
}

export function draftOf(r: CreatorResume | null): Draft {
  const age = ageFromBirthYear(r?.birth_year);
  const c = r?.country ?? '';
  const known = COUNTRIES.some((x) => x.key === c);
  return {
    age: age ? String(age) : '',
    gender: r?.gender ?? null,
    country: known ? c : c ? 'other' : '',
    otherCountry: known ? '' : c,
    city: r?.location ?? '',
    languages: r?.languages ?? [],
    niches: (r?.niches ?? []).slice(0, MAX_NICHES),
    tiktok: r?.tiktok ?? '',
    tiktokF: r?.tiktok_followers != null ? String(r.tiktok_followers) : '',
    instagram: r?.instagram ?? '',
    instagramF: r?.instagram_followers != null ? String(r.instagram_followers) : '',
    youtube: r?.youtube ?? '',
    youtubeF: r?.youtube_followers != null ? String(r.youtube_followers) : '',
    videos: (r?.portfolio ?? []).map((p) => p.url).filter(isVideoLink).slice(0, MAX_VIDEOS),
    listed: r?.listed ?? true,
  };
}

/** What the draft saves. An age that is not allowed is left out, so the rest still saves. */
export function patchOf(d: Draft, notes: Map<string, string> = new Map()): ResumePatch {
  const age = num(d.age);
  const patch: ResumePatch = {
    birth_year: age !== null ? birthYearFromAge(age) : null,
    gender: d.gender,
    country: d.country === 'other' ? d.otherCountry.trim() || null : d.country || null,
    location: d.city.trim() || null,
    languages: d.languages,
    niches: d.niches,
    tiktok: cleanHandle(d.tiktok) || null,
    tiktok_followers: num(d.tiktokF),
    instagram: cleanHandle(d.instagram) || null,
    instagram_followers: num(d.instagramF),
    youtube: cleanHandle(d.youtube) || null,
    youtube_followers: num(d.youtubeF),
    portfolio: d.videos.map((url): PortfolioLink => {
      const note = notes.get(url);
      return note ? { url, note } : { url };
    }),
    listed: d.listed,
  };
  if (ageBadOf(d)) delete patch.birth_year;
  return patch;
}

export function doneOf(d: Draft): Record<Tab, boolean> {
  return {
    you: !!d.age && !ageBadOf(d) && !!d.gender && !!(d.country === 'other' ? d.otherCountry.trim() : d.country),
    languages: d.languages.length > 0,
    interests: d.niches.length > 0,
    socials: !!(cleanHandle(d.tiktok) || cleanHandle(d.instagram) || cleanHandle(d.youtube)),
    videos: d.videos.length > 0,
  };
}

/** The first tab with something left to fill in; the first tab when all five are done. */
export function firstOpenTab(done: Record<Tab, boolean>): Tab {
  return TABS.find((t) => !done[t.key])?.key ?? 'you';
}

export function ResumeEditor({ resume, onSave, onBack, startTab }: ResumeEditorProps) {
  const insets = useSafeAreaInsets();
  const [d, setD] = useState<Draft>(() => draftOf(resume));
  const [tab, setTab] = useState<Tab>(() => startTab ?? firstOpenTab(doneOf(draftOf(resume))));
  const [state, setState] = useState<SaveState>('idle');
  const [paste, setPaste] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);

  const ageBad = ageBadOf(d);
  const done = doneOf(d);
  const doneCount = TABS.filter((t) => done[t.key]).length;

  // Every change saves itself a moment after the last keystroke, one save at a
  // time so an older one never lands on top of a newer one, and once more on
  // the way out if a save is still waiting.
  const latest = useRef(d);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);
  const again = useRef(false);
  const saveRef = useRef(onSave);
  // Notes written on the website stay with their links.
  const notes = useRef(new Map((resume?.portfolio ?? []).filter((v) => !!v.note).map((v) => [v.url, v.note ?? ''])));
  useEffect(() => {
    saveRef.current = onSave;
  }, [onSave]);

  const flush = useCallback(async () => {
    timer.current = null;
    if (saving.current) {
      again.current = true;
      return;
    }
    saving.current = true;
    setState('saving');
    let ok = true;
    do {
      again.current = false;
      try {
        await saveRef.current(patchOf(latest.current, notes.current));
        ok = true;
      } catch {
        ok = false;
      }
    } while (again.current);
    saving.current = false;
    setState(ok ? 'saved' : 'error');
  }, []);

  const change = (patch: Partial<Draft>) => {
    setD((cur) => {
      const next = { ...cur, ...patch };
      latest.current = next;
      return next;
    });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 700);
  };

  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        void flush();
      }
    },
    [flush],
  );

  const pick = (key: 'languages' | 'niches', value: string, max: number) => {
    const list = d[key];
    if (list.includes(value)) change({ [key]: list.filter((x) => x !== value) });
    else if (list.length < max) change({ [key]: [...list, value] });
    else return;
    tap();
  };

  /** Adds the link in the field. Answers false, with the reason shown, when it cannot. */
  const addVideo = (raw: string): boolean => {
    const url = raw.trim();
    if (!isVideoLink(url)) {
      setPasteError('Paste a full link');
      return false;
    }
    if (d.videos.includes(url)) {
      setPasteError('Already added');
      return false;
    }
    if (d.videos.length >= MAX_VIDEOS) return false;
    change({ videos: [...d.videos, url] });
    setPaste('');
    setPasteError(null);
    tap();
    return true;
  };

  const onPaste = (v: string) => {
    setPasteError(null);
    // A whole link arriving at once is a paste: it goes straight in.
    if (v.length - paste.length > 8 && isVideoLink(v.trim()) && addVideo(v)) return;
    setPaste(v);
  };

  return (
    <Screen back={onBack} title="Edit profile" tabRoot={!onBack} right={
        // A fixed slot the badge hangs out of, so the title does not move when it appears.
        <View style={{ width: 44, height: 36, justifyContent: 'center' }}>
          <View style={{ position: 'absolute', right: 0 }}>
            <SaveBadge state={state} onRetry={() => void flush()} />
          </View>
        </View>
      }>
      <View style={{ flex: 1, paddingHorizontal: space.screen }}>
        <Progress done={TABS.map((t) => done[t.key])} count={doneCount} />
        <TabRow value={tab} onChange={setTab} done={done} />

        <ScrollView
          alwaysBounceVertical={false}
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
          style={{ flex: 1, marginHorizontal: -space.screen }}
          contentContainerStyle={{ paddingHorizontal: space.screen, paddingTop: 20, paddingBottom: onBack ? insets.bottom + 16 : 16 }}
        >
          {tab === 'you' ? (
            <Animated.View key="you" entering={FadeIn.duration(180)}>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <Field label="Age" value={d.age} onChange={(v) => change({ age: digits(v).slice(0, 3) })} keyboardType="number-pad" placeholder="22" returnKeyType="done" style={{ width: 92, marginBottom: 0 }} />
                <Field label="City" value={d.city} onChange={(v) => change({ city: v })} placeholder="Austin" maxLength={80} autoCapitalize="words" autoCorrect={false} returnKeyType="done" style={{ flex: 1, marginBottom: 0 }} />
              </View>
              {ageBad ? (
                <Animated.Text entering={FadeIn.duration(160)} style={[text.meta, { marginTop: 6, color: color.pink, fontWeight: '600' }]}>
                  {`Age must be ${MIN_AGE} to ${MAX_AGE}`}
                </Animated.Text>
              ) : null}
              <Label>Country</Label>
              <Pills
                options={[...COUNTRIES, { key: 'other', label: 'Other' }]}
                value={d.country ? [d.country] : []}
                onToggle={(k) => {
                  tap();
                  change({ country: d.country === k ? '' : k });
                }}
              />
              {d.country === 'other' ? (
                <Animated.View entering={FadeIn.duration(180)}>
                  <Field value={d.otherCountry} onChange={(v) => change({ otherCountry: v })} placeholder="Your country" maxLength={60} autoCapitalize="words" autoFocus={!d.otherCountry} returnKeyType="done" style={{ marginTop: 12, marginBottom: 0 }} />
                </Animated.View>
              ) : null}
              <Label>Gender</Label>
              <Pills
                options={GENDERS}
                value={d.gender ? [d.gender] : []}
                onToggle={(k) => {
                  tap();
                  change({ gender: d.gender === k ? null : k });
                }}
              />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 24, paddingHorizontal: 16, height: 56, backgroundColor: color.card, borderRadius: radius.card, ...shadow.card }}>
                <Text style={[text.row, { flex: 1 }]}>Show me to brands</Text>
                <Toggle on={d.listed} onChange={(v) => change({ listed: v })} accessibilityLabel="Show me to brands" />
              </View>
            </Animated.View>
          ) : null}

          {tab === 'languages' ? (
            <Animated.View key="languages" entering={FadeIn.duration(180)}>
              <Count n={d.languages.length} max={MAX_LANGUAGES} />
              <LanguagePicker value={d.languages} onToggle={(k) => pick('languages', k, MAX_LANGUAGES)} max={MAX_LANGUAGES} />
            </Animated.View>
          ) : null}

          {tab === 'interests' ? (
            <Animated.View key="interests" entering={FadeIn.duration(180)}>
              <Count n={d.niches.length} max={MAX_NICHES} />
              <Pills options={NICHES} value={d.niches} onToggle={(k) => pick('niches', k, MAX_NICHES)} />
            </Animated.View>
          ) : null}

          {tab === 'socials' ? (
            <Animated.View key="socials" entering={FadeIn.duration(180)} style={{ padding: 12, gap: 10, backgroundColor: color.card, borderRadius: radius.card, ...shadow.card }}>
              <Social platform="tiktok" name="TikTok" handle={d.tiktok} onHandle={(v) => change({ tiktok: cleanHandle(v) })} followers={d.tiktokF} onFollowers={(v) => change({ tiktokF: digits(v).slice(0, 9) })} />
              <Social platform="instagram" name="Instagram" handle={d.instagram} onHandle={(v) => change({ instagram: cleanHandle(v) })} followers={d.instagramF} onFollowers={(v) => change({ instagramF: digits(v).slice(0, 9) })} />
              <Social platform="youtube" name="YouTube" handle={d.youtube} onHandle={(v) => change({ youtube: cleanHandle(v) })} followers={d.youtubeF} onFollowers={(v) => change({ youtubeF: digits(v).slice(0, 9) })} />
            </Animated.View>
          ) : null}

          {tab === 'videos' ? (
            <Animated.View key="videos" entering={FadeIn.duration(180)}>
              {d.videos.length < MAX_VIDEOS ? (
                <>
                  <Field
                    value={paste}
                    onChange={onPaste}
                    placeholder="Paste a video link"
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    returnKeyType="done"
                    onSubmitEditing={() => (paste.trim() ? void addVideo(paste) : undefined)}
                    right={
                      paste.trim() ? (
                        <Press accessibilityRole="button" accessibilityLabel="Add video" onPress={() => void addVideo(paste)} hitSlop={8} style={{ height: 28, marginVertical: -4, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: color.blue, justifyContent: 'center' }}>
                          <Text style={{ fontSize: 13, fontWeight: '700', color: color.white }}>Add</Text>
                        </Press>
                      ) : (
                        <Icon name="link" size={20} color={color.grey3} />
                      )
                    }
                    style={{ marginBottom: 0 }}
                  />
                  {pasteError ? (
                    <Animated.Text entering={FadeIn.duration(160)} style={[text.meta, { marginTop: 6, color: color.pink, fontWeight: '600' }]}>
                      {pasteError}
                    </Animated.Text>
                  ) : null}
                </>
              ) : null}
              <View style={{ marginTop: d.videos.length < MAX_VIDEOS ? 16 : 0 }}>
                <Count n={d.videos.length} max={MAX_VIDEOS} />
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {Array.from({ length: MAX_VIDEOS }, (_, i) => {
                  const url = d.videos[i];
                  return url ? (
                    <VideoTile key={url} url={url} onRemove={() => change({ videos: d.videos.filter((x) => x !== url) })} />
                  ) : (
                    <View key={`empty-${i}`} style={{ flex: 1, aspectRatio: 9 / 16, borderRadius: radius.card, borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.grey3, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="add" size={26} color={color.grey3} />
                    </View>
                  );
                })}
              </View>
            </Animated.View>
          ) : null}
        </ScrollView>
      </View>
    </Screen>
  );
}

/** How much of the profile is filled in: a segment a tab, green once it has something. */
function Progress({ done, count }: { done: boolean[]; count: number }) {
  const all = count === done.length;
  return (
    <View accessibilityLabel={`${count} of ${done.length} filled in`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: 20, marginTop: 4, marginBottom: 10 }}>
      <View style={{ flex: 1, flexDirection: 'row', gap: 4 }}>
        {done.map((on, i) => (
          <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: on ? color.green : color.grey2 }} />
        ))}
      </View>
      {all ? (
        <Animated.View key="all" entering={FadeIn.duration(180)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Icon name="check_circle" size={16} color={color.green} />
          <Text style={[text.meta, { fontWeight: '700', color: color.green }]}>Complete</Text>
        </Animated.View>
      ) : (
        <Text style={[text.meta, { fontWeight: '700', fontVariant: ['tabular-nums'] }]}>{`${count} of ${done.length}`}</Text>
      )}
    </View>
  );
}

function TabRow({ value, onChange, done }: { value: Tab; onChange: (t: Tab) => void; done: Record<Tab, boolean> }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: color.grey2 }}>
      {TABS.map((t) => {
        const on = t.key === value;
        return (
          <Press
            key={t.key}
            onPress={() => {
              if (!on) onChange(t.key);
            }}
            haptic={!on}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={{ height: 42, justifyContent: 'center' }}
          >
            <View>
              <Text style={{ fontSize: 15, lineHeight: 19, fontWeight: on ? '700' : '600', color: on ? color.blueDeep : color.grey4 }}>{t.label}</Text>
              {done[t.key] ? (
                <Animated.View entering={FadeIn.duration(180)} style={{ position: 'absolute', top: -3, right: -9, width: 8, height: 8, borderRadius: 4, backgroundColor: color.green }} />
              ) : null}
            </View>
            {on ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: -1, height: 3, borderRadius: 2, backgroundColor: color.blue }} /> : null}
          </Press>
        );
      })}
    </View>
  );
}

function SaveBadge({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  const pop = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: pop.get() }] }));
  useEffect(() => {
    if (state === 'saved') pop.set(withSequence(withSpring(1.18, { damping: 7, stiffness: 420 }), withSpring(1, { damping: 12 })));
  }, [state, pop]);

  if (state === 'idle') return null;
  if (state === 'saving') return <ActivityIndicator size="small" color={color.grey4} style={{ marginRight: 8 }} accessibilityLabel="Saving" />;
  if (state === 'error') {
    return (
      <Press onPress={onRetry} accessibilityRole="button" accessibilityLabel="Not saved. Try again" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: color.pinkTint }}>
        <Icon name="refresh" size={16} color={color.pink} />
        <Text style={[text.meta, { color: color.pink, fontWeight: '700' }]}>Not saved</Text>
      </Press>
    );
  }
  return (
    <Animated.View entering={FadeIn} exiting={FadeOut} style={[{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, paddingHorizontal: 8 }, style]}>
      <Icon name="check_circle" size={18} color={color.green} />
      <Text style={[text.meta, { color: color.green, fontWeight: '700' }]}>Saved</Text>
    </Animated.View>
  );
}

function Label({ children }: { children: string }) {
  return <Text style={[text.meta, { marginTop: 20, marginBottom: 8 }]}>{children}</Text>;
}

function Count({ n, max }: { n: number; max: number }) {
  return <Text style={[text.meta, { marginBottom: 12, fontWeight: '700', color: n >= max ? color.blueDeep : color.grey4 }]}>{`${n} of ${max}`}</Text>;
}

/** One platform on one line: its mark, the handle, the followers. */
function Social({
  platform,
  name,
  handle: h,
  onHandle,
  followers,
  onFollowers,
}: {
  platform: 'tiktok' | 'instagram' | 'youtube';
  name: string;
  handle: string;
  onHandle: (v: string) => void;
  followers: string;
  onFollowers: (v: string) => void;
}) {
  const next = useRef<TextInputInstance>(null);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      {platform === 'youtube' ? (
        <View style={{ width: 36, height: 36, borderRadius: radius.pill, backgroundColor: YOUTUBE_RED, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="play_arrow" size={22} color={color.white} />
        </View>
      ) : (
        <PlatformBadge platform={platform} size={36} />
      )}
      <Box flex>
        <Text style={{ fontSize: 15, color: color.grey4, marginRight: 1 }}>@</Text>
        <TextInput
          value={h.replace(/^@+/, '')}
          onChangeText={onHandle}
          placeholder={name}
          placeholderTextColor={color.grey3}
          accessibilityLabel={`${name} handle`}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => next.current?.focus()}
          style={{ flex: 1, padding: 0, fontSize: 15, color: color.ink }}
        />
      </Box>
      <Box>
        <TextInput
          ref={next}
          value={grouped(followers)}
          onChangeText={onFollowers}
          placeholder="Followers"
          placeholderTextColor={color.grey3}
          accessibilityLabel={`${name} followers`}
          keyboardType="number-pad"
          style={{ flex: 1, padding: 0, fontSize: 15, color: color.ink, fontVariant: ['tabular-nums'] }}
        />
      </Box>
    </View>
  );
}

function Box({ children, flex }: { children: ReactNode; flex?: boolean }) {
  return (
    <View style={{ flex: flex ? 1 : undefined, width: flex ? undefined : 108, height: 44, borderRadius: 12, backgroundColor: color.grey1, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center' }}>
      {children}
    </View>
  );
}
