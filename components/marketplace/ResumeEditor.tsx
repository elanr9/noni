// A creator's profile: what brands see, sort and filter on. It is asked the
// way a good app asks: one question a page, a big line on top, the answer
// under it and Continue at the bottom, riding above the keyboard. The sign up
// chat already asked the name, age, gender and country, so none of them is
// asked again here. Every change saves itself a moment after it is made.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Text, View, type TextStyle, type ViewStyle } from 'react-native';
import * as Clipboard from 'expo-clipboard';

import {
  COUNTRIES,
  MAX_LANGUAGES,
  MAX_NICHES,
  MAX_VIDEOS,
  LANGUAGES,
  NICHES,
  bareHandle,
  customLanguageKey,
  languageLabel,
  ageFromBirthYear,
  birthYearFromAge,
  type CreatorResume,
  type Gender,
  type PortfolioLink,
} from '../../lib/marketplace';
import { isVideoLink } from '../../lib/video-thumb';
import { color, radius, shadow } from '../../theme/v2';
import { VideoTile } from '../creator/v2/profile/VideoTile';
import { CHOICE, CHOICE_ON, Field, FlowScreen, PickRow, PickerField, ROW, ROW_TEXT, StateSheet, Tick, splitHometown } from '../creator/v2/flow/kit';
import { SocialMark as SharedSocialMark } from '../shared/SocialMark';
import { Avatar, Button, Icon, Press, Sheet, tap, type IconName } from '../v2';
import { toast } from '../v2/Toast';

export type ResumePatch = Partial<Omit<CreatorResume, 'user_id'>>;
/** The parts of the profile a link can open the editor on. */
export type Tab = 'you' | 'languages' | 'interests' | 'socials' | 'videos';

export interface ResumeEditorProps {
  resume: CreatorResume | null;
  onSave: (patch: ResumePatch) => Promise<void>;
  onBack: () => void;
  /** Opens on this part to change one thing. Without it the questions run from the first. */
  startTab?: Tab;
  /** Their name, shown under the photo as a brand will see it. */
  name?: string | null;
  photo?: string | null;
  photoBusy?: boolean;
  onPhoto?: () => void;
}

export type Social = 'instagram' | 'tiktok' | 'youtube' | 'linkedin' | 'x';

export type Draft = {
  bio: string;
  age: string;
  gender: Gender | null;
  country: string;
  otherCountry: string;
  city: string;
  /** The state the city is in, by its full name. Saved after the city: "Austin, Texas". */
  state: string;
  languages: string[];
  niches: string[];
  tiktok: string;
  tiktokF: string;
  instagram: string;
  instagramF: string;
  youtube: string;
  youtubeF: string;
  linkedin: string;
  x: string;
  videos: string[];
  listed: boolean;
};

type Step = 'photo' | 'hometown' | 'bio' | 'languages' | 'interests' | 'socials' | 'handles' | 'videos';

const STEPS: Step[] = ['photo', 'hometown', 'bio', 'languages', 'interests', 'socials', 'handles', 'videos'];
const START: Record<Tab, Step> = { you: 'photo', languages: 'languages', interests: 'interests', socials: 'socials', videos: 'videos' };

const TITLE: Record<Step, string> = {
  photo: 'Add your profile picture',
  hometown: "What's your hometown?",
  bio: 'Tell us about yourself',
  languages: 'What languages do you speak?',
  interests: 'What do you post about?',
  socials: 'Which socials do you use?',
  handles: "What's your username?",
  videos: 'Add your best videos',
};

/** `lead` is the fixed part shown in front of what they type, so it is plain that only the last part is wanted. A pasted link is cut down to it. */
export const SOCIALS: { key: Social; name: string; placeholder: string; lead: string }[] = [
  { key: 'instagram', name: 'Instagram', placeholder: 'username', lead: '@' },
  { key: 'tiktok', name: 'TikTok', placeholder: 'username', lead: '@' },
  { key: 'youtube', name: 'YouTube', placeholder: 'channel', lead: '@' },
  { key: 'linkedin', name: 'LinkedIn', placeholder: 'username', lead: 'linkedin.com/in/' },
  { key: 'x', name: 'X', placeholder: 'username', lead: '@' },
];

/** Interests a creator picks from. "Other" says nothing to a brand, so it is not offered. */
const INTERESTS = NICHES.filter((n) => n.key !== 'other');

export const NICHE_ICON: Record<(typeof NICHES)[number]['key'], IconName> = {
  social: 'group',
  finance: 'payments',
  entertainment: 'movie',
  music: 'music_note',
  fitness: 'fitness_center',
  education: 'school',
  travel: 'flight',
  lifestyle: 'favorite',
  tech: 'smartphone',
  photo_video: 'photo_camera',
  food: 'restaurant',
  home_family: 'home',
  fashion_beauty: 'spa',
  sports: 'sports_basketball',
  gaming: 'sports_esports',
  other: 'more_horiz',
};

export const MAX_BIO = 160;
const MIN_AGE = 18;
const MAX_AGE = 100;

const num = (v: string) => (v ? Number(v) : null);

/** A handle as the platforms write it: no @, no spaces, and the name out of a pasted profile link. */
export function cleanHandle(v: string): string {
  const link = v.match(/(?:tiktok\.com|instagram\.com|youtube\.com|twitter\.com|x\.com|linkedin\.com\/in)\/@?([A-Za-z0-9._-]+)/i);
  return (link ? link[1] : v).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 60);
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
    bio: (r?.bio ?? '').slice(0, MAX_BIO),
    age: age ? String(age) : '',
    gender: r?.gender ?? null,
    country: known ? c : c ? 'other' : '',
    otherCountry: known ? '' : c,
    ...splitHometown(r?.location ?? ''),
    languages: r?.languages ?? [],
    niches: (r?.niches ?? []).filter((n) => n !== 'other').slice(0, MAX_NICHES),
    tiktok: bareHandle(r?.tiktok) ?? '',
    tiktokF: r?.tiktok_followers != null ? String(r.tiktok_followers) : '',
    instagram: bareHandle(r?.instagram) ?? '',
    instagramF: r?.instagram_followers != null ? String(r.instagram_followers) : '',
    youtube: bareHandle(r?.youtube) ?? '',
    youtubeF: r?.youtube_followers != null ? String(r.youtube_followers) : '',
    linkedin: bareHandle(r?.linkedin) ?? '',
    x: bareHandle(r?.x) ?? '',
    videos: (r?.portfolio ?? []).map((p) => p.url).filter(isVideoLink).slice(0, MAX_VIDEOS),
    listed: r?.listed ?? true,
  };
}

/** What the draft saves. An age that is not allowed is left out, so the rest still saves. A removed account takes its followers with it. */
export function patchOf(d: Draft, notes: Map<string, string> = new Map()): ResumePatch {
  const age = num(d.age);
  const tiktok = cleanHandle(d.tiktok) || null;
  const instagram = cleanHandle(d.instagram) || null;
  const youtube = cleanHandle(d.youtube) || null;
  const patch: ResumePatch = {
    bio: d.bio.trim().slice(0, MAX_BIO) || null,
    birth_year: age !== null ? birthYearFromAge(age) : null,
    gender: d.gender,
    country: d.country === 'other' ? d.otherCountry.trim() || null : d.country || null,
    location: [d.city.trim().replace(/,+$/, ''), d.state].filter(Boolean).join(', ') || null,
    languages: d.languages,
    niches: d.niches,
    tiktok,
    tiktok_followers: tiktok ? num(d.tiktokF) : null,
    instagram,
    instagram_followers: instagram ? num(d.instagramF) : null,
    youtube,
    youtube_followers: youtube ? num(d.youtubeF) : null,
    linkedin: cleanHandle(d.linkedin) || null,
    x: cleanHandle(d.x) || null,
    portfolio: d.videos.map((url): PortfolioLink => {
      const note = notes.get(url);
      return note ? { url, note } : { url };
    }),
    listed: d.listed,
  };
  if (ageBadOf(d)) delete patch.birth_year;
  return patch;
}

export function ResumeEditor({ resume, onSave, onBack, startTab, name, photo, photoBusy, onPhoto }: ResumeEditorProps) {
  const [d, setD] = useState<Draft>(() => draftOf(resume));
  const [step, setStep] = useState<Step>(startTab ? START[startTab] : 'photo');
  // The socials they said they use; one with a username saved is in from the start.
  const [used, setUsed] = useState<Social[]>(() => {
    const first = draftOf(resume);
    return SOCIALS.filter((s) => !!first[s.key]).map((s) => s.key);
  });
  const [paste, setPaste] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [statesOpen, setStatesOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const pickState = (name: string) => {
    tap();
    change({ state: name });
    setStatesOpen(false);
  };
  const openStates = () => {
    Keyboard.dismiss();
    setStatesOpen(true);
  };

  // Every change saves itself a moment after it is made, one save at a time so
  // an older one never lands on top of a newer one, and once more on the way
  // out if a save is still waiting.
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
    if (!ok) toast.error('Could not save. Try again.', { label: 'Retry', onPress: () => void flush() });
  }, []);

  const change = (patch: Partial<Draft>) => {
    setError(null);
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
  };

  const toggleSocial = (key: Social) => {
    setError(null);
    if (used.includes(key)) {
      setUsed(used.filter((k) => k !== key));
      // One they no longer use takes its username with it.
      change({ [key]: '' });
    } else setUsed(SOCIALS.filter((s) => s.key === key || used.includes(s.key)).map((s) => s.key));
  };

  /** Adds the link in the field. Answers false, with the reason shown, when it cannot. */
  const addVideo = (raw: string): boolean => {
    const url = raw.trim();
    if (!isVideoLink(url)) {
      setError('Paste a full link');
      return false;
    }
    if (d.videos.includes(url)) {
      setError('Already added');
      return false;
    }
    if (d.videos.length >= MAX_VIDEOS) return false;
    change({ videos: [...d.videos, url] });
    setPaste('');
    setLinkOpen(false);
    tap();
    return true;
  };

  /** An empty card takes the link they just copied. With no link copied it opens a field to paste one into. */
  const fillSlot = async () => {
    setError(null);
    let copied = '';
    try {
      copied = (await Clipboard.getStringAsync()).trim();
    } catch {
      copied = '';
    }
    if (isVideoLink(copied) && !d.videos.includes(copied) && addVideo(copied)) return;
    setError(null);
    setPaste('');
    setLinkOpen(true);
  };

  const onPaste = (v: string) => {
    setError(null);
    // A whole link arriving at once is a paste: it goes straight in.
    if (v.length - paste.length > 8 && isVideoLink(v.trim()) && addVideo(v)) return;
    setPaste(v);
  };

  const steps = STEPS.filter((s) => (s === 'photo' ? !!onPhoto : true));
  const at = Math.max(0, steps.indexOf(step));
  const last = at === steps.length - 1;

  const go = (to: Step) => {
    setError(null);
    setStep(to);
  };

  const filled: Record<Step, boolean> = {
    photo: !!photo,
    hometown: !!d.city.trim() && !!d.state,
    bio: !!d.bio.trim(),
    languages: d.languages.length > 0,
    interests: d.niches.length > 0,
    socials: used.length > 0,
    handles: used.every((k) => !!cleanHandle(d[k])),
    videos: d.videos.length > 0,
  };
  // Every question is answered before the next one: there is no skipping. Videos are the one a creator can leave empty.

  const next = () => {
    // A campaign posts to TikTok or Instagram, so one of the two has to be theirs.
    if (step === 'socials' && !used.includes('instagram') && !used.includes('tiktok')) {
      setError('Pick Instagram or TikTok');
      return;
    }
    if (last) onBack();
    else go(steps[at + 1]);
  };

  const back = () => (at > 0 && !startTab ? go(steps[at - 1]) : onBack());

  const cta = step === 'photo' && !photo ? { label: 'Choose a photo', onPress: () => onPhoto?.(), off: !!photoBusy } : { label: last ? 'Done' : 'Continue', onPress: next, off: !filled[step] && step !== 'videos' };
  // The bio line is the owner's own words.
  const sub = step === 'bio' ? '(This is for your bio!)' : step === 'languages' || step === 'interests' ? 'Pick up to 5' : step === 'videos' ? 'TikTok, Instagram or YouTube' : null;

  return (
    <>
      <FlowScreen step={step} at={at + 1} total={steps.length} onBack={back} title={step === 'handles' && used.length > 1 ? 'What are your usernames?' : TITLE[step]} sub={sub} cta={cta} error={linkOpen ? null : error}>
            {step === 'photo' ? (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 96 }}>
                <Press accessibilityRole="button" accessibilityLabel={photo ? 'Change photo' : 'Choose a photo'} accessibilityState={{ busy: photoBusy }} onPress={onPhoto} disabled={photoBusy}>
                  {photo ? (
                    <Avatar photo={photo} size={PHOTO} ring={false} />
                  ) : (
                    <View style={{ width: PHOTO, height: PHOTO, borderRadius: radius.pill, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="person" size={112} color={color.grey2} />
                    </View>
                  )}
                  {photoBusy ? (
                    <View style={{ position: 'absolute', top: 0, left: 0, width: PHOTO, height: PHOTO, borderRadius: radius.pill, backgroundColor: color.scrim, alignItems: 'center', justifyContent: 'center' }}>
                      <ActivityIndicator color={color.white} />
                    </View>
                  ) : (
                    <View style={{ position: 'absolute', right: 8, bottom: 8, width: 54, height: 54, borderRadius: radius.pill, backgroundColor: color.blue, borderWidth: 4, borderColor: color.card, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name={photo ? 'edit' : 'add'} size={photo ? 22 : 28} weight={700} color={color.white} />
                    </View>
                  )}
                </Press>
                {name?.trim() ? <Text numberOfLines={1} style={{ marginTop: 22, fontSize: 26, lineHeight: 31, fontWeight: '800', letterSpacing: -0.7, color: color.ink }}>{name.trim()}</Text> : null}
              </View>
            ) : null}

            {step === 'hometown' ? (
              // One line, read like an address: the city typed, the state picked beside it.
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Field value={d.city} onChange={(v) => change({ city: v })} placeholder="City" accessibilityLabel="City" autoFocus={!d.city} maxLength={60} autoCapitalize="words" autoCorrect={false} textContentType="addressCity" returnKeyType="next" onSubmitEditing={() => (d.state ? undefined : openStates())} style={{ flex: 1 }} />
                <PickerField label="State" value={d.state} onPress={openStates} style={{ width: 150 }} />
              </View>
            ) : null}

            {step === 'bio' ? (
              <>
                <Field value={d.bio} onChange={(v) => change({ bio: v.replace(/\n+/g, ' ').slice(0, MAX_BIO) })} placeholder="College soccer player, fitness and study content" accessibilityLabel="Bio" autoFocus multiline maxLength={MAX_BIO} submitBehavior="blurAndSubmit" returnKeyType="done" />
                <Text style={{ marginTop: 8, alignSelf: 'flex-end', fontSize: 14, fontWeight: '600', color: d.bio.length >= MAX_BIO ? color.pink : color.grey3, fontVariant: ['tabular-nums'] }}>{`${MAX_BIO - d.bio.length} left`}</Text>
              </>
            ) : null}

            {step === 'languages' ? <Languages value={d.languages} onToggle={(k) => pick('languages', k, MAX_LANGUAGES)} /> : null}

            {step === 'interests' ? (
              <View style={{ gap: 10 }}>
                {[0, 3, 6, 9, 12].map((from) => (
                  <View key={from} style={{ flexDirection: 'row', gap: 10 }}>
                    {INTERESTS.slice(from, from + 3).map((n) => {
                      const on = d.niches.includes(n.key);
                      // Five picked: the rest step back until one is let go.
                      const closed = !on && d.niches.length >= MAX_NICHES;
                      return (
                        <Press key={n.key} accessibilityRole="checkbox" accessibilityLabel={n.label} accessibilityState={{ checked: on, disabled: closed }} disabled={closed} onPress={() => pick('niches', n.key, MAX_NICHES)} style={[CHOICE, on ? CHOICE_ON : null, { flex: 1, height: 88, borderRadius: 22, alignItems: 'center', justifyContent: 'center', gap: 8, opacity: closed ? 0.4 : 1 }]}>
                          <Icon name={NICHE_ICON[n.key]} size={28} color={on ? color.white : color.ink} />
                          <Text numberOfLines={1} style={{ alignSelf: 'stretch', textAlign: 'center', paddingHorizontal: 2, fontSize: 14, lineHeight: 18, fontWeight: '700', letterSpacing: -0.3, color: on ? color.white : color.ink }}>{n.label}</Text>
                        </Press>
                      );
                    })}
                  </View>
                ))}
              </View>
            ) : null}

            {step === 'socials' ? (
              <View style={{ gap: 10 }}>
                {SOCIALS.map((s) => {
                  const on = used.includes(s.key);
                  return (
                    <Press key={s.key} accessibilityRole="checkbox" accessibilityLabel={s.name} accessibilityState={{ checked: on }} onPress={() => toggleSocial(s.key)} style={[CHOICE, on ? CHOICE_ON : null, { height: 68, flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 14, paddingRight: 18 }]}>
                      <View style={{ padding: 2, borderRadius: radius.pill, backgroundColor: color.card }}>
                        <SocialMark social={s.key} size={38} />
                      </View>
                      <Text style={{ flex: 1, fontSize: 18, fontWeight: '700', letterSpacing: -0.3, color: on ? color.white : color.ink }}>{s.name}</Text>
                      <Tick on={on} />
                    </Press>
                  );
                })}
              </View>
            ) : null}

            {step === 'handles' ? (
              <View style={{ gap: 12 }}>
                {SOCIALS.filter((s) => used.includes(s.key)).map((s, i) => (
                  <Field
                    key={s.key}
                    value={d[s.key]}
                    onChange={(v) => change({ [s.key]: cleanHandle(v) })}
                    placeholder={s.placeholder}
                    accessibilityLabel={`${s.name} username`}
                    autoFocus={i === 0 && !d[s.key]}
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    returnKeyType="done"
                    left={
                      <>
                        <SocialMark social={s.key} size={30} />
                        <Text style={{ marginLeft: 4, marginRight: s.lead === '@' ? -6 : -10, fontSize: 18, fontWeight: '600', letterSpacing: -0.2, color: color.grey3 }}>{s.lead}</Text>
                      </>
                    }
                  />
                ))}
              </View>
            ) : null}

            {step === 'videos' ? (
              // Three phone shaped cards, fanned like prints on a table: the first video in the middle and on top.
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 56 }}>
                <View style={{ width: CARD_W + FAN * 2, height: CARD_H + 26 }}>
                  {[1, 2, 0].map((i) => {
                    const url = d.videos[i];
                    const next = !url && i === d.videos.length;
                    return (
                      <View key={i} style={{ position: 'absolute', left: FAN + FAN_AT[i].x, top: FAN_AT[i].y, width: CARD_W, height: CARD_H, transform: [{ rotate: FAN_AT[i].turn }], borderRadius: 22, borderWidth: 4, borderColor: color.card, backgroundColor: color.card, ...shadow.card }}>
                        {url ? (
                          <>
                            <VideoTile url={url} />
                            {/* On the outer corner, so the card in front never covers it. */}
                            <Press accessibilityRole="button" accessibilityLabel="Remove video" hitSlop={10} onPress={() => change({ videos: d.videos.filter((x) => x !== url) })} style={[{ position: 'absolute', top: 8, width: 30, height: 30, borderRadius: radius.pill, backgroundColor: color.scrim, alignItems: 'center', justifyContent: 'center' }, i === 1 ? { left: 8 } : { right: 8 }]}>
                              <Icon name="close" size={17} weight={700} color={color.white} />
                            </Press>
                          </>
                        ) : (
                          // A card behind keeps its plus in the part that shows.
                          <Press accessibilityRole="button" accessibilityLabel="Add a video" onPress={() => void fillSlot()} style={{ flex: 1, borderRadius: 18, backgroundColor: next ? color.blueTint : color.grey1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingRight: i === 1 ? CARD_W - FAN : 0, paddingLeft: i === 2 ? CARD_W - FAN : 0 }}>
                            <View style={{ width: i === 0 ? 52 : 44, height: i === 0 ? 52 : 44, borderRadius: radius.pill, backgroundColor: next ? color.blue : color.grey2, alignItems: 'center', justifyContent: 'center' }}>
                              <Icon name="add" size={30} weight={700} color={color.white} />
                            </View>
                            {next && i === 0 ? <Text style={{ fontSize: 16, fontWeight: '700', letterSpacing: -0.2, color: color.blueDeep }}>Paste link</Text> : null}
                          </Press>
                        )}
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : null}

      </FlowScreen>
      <Sheet open={linkOpen} onClose={() => setLinkOpen(false)} title="Add a video" footer={<Button label="Add" disabled={!paste.trim()} onPress={() => void addVideo(paste)} />}>
        <Field value={paste} onChange={onPaste} placeholder="Paste a TikTok or Instagram link" accessibilityLabel="Video link" autoFocus={linkOpen} autoCapitalize="none" autoCorrect={false} keyboardType="url" returnKeyType="done" onSubmitEditing={() => (paste.trim() ? void addVideo(paste) : undefined)} />
        {error ? <Text accessibilityRole="alert" style={{ marginTop: 10, fontSize: 15, fontWeight: '600', color: color.pink }}>{error}</Text> : null}
      </Sheet>
      <StateSheet open={statesOpen} onClose={() => setStatesOpen(false)} value={d.state} onPick={(st) => pickState(st.name)} />
    </>
  );
}

const PHOTO = 216;
// The video cards: 9 by 16, the two behind turned a little and set to each side.
const CARD_W = 150;
const CARD_H = 267;
const FAN = 96;
const FAN_AT = [
  { x: 0, y: 0, turn: '0deg' },
  { x: -FAN, y: 22, turn: '-7deg' },
  { x: FAN, y: 22, turn: '7deg' },
];

function SocialMark({ social, size }: { social: Social; size: number }) {
  return <SharedSocialMark k={social} size={size} round />;
}

/**
 * Languages as big words to tap: the ten asked for most, then anything else
 * they picked, then More, which opens every language with a search. A word
 * never moves when it is tapped.
 */
function Languages({ value, onToggle }: { value: string[]; onToggle: (key: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const top = LANGUAGES.slice(0, TOP_LANGUAGES);
  const shown = [...top, ...value.filter((k) => !top.some((l) => l.key === k)).map((k) => ({ key: k, label: languageLabel(k) }))];
  const full = value.length >= MAX_LANGUAGES;
  const q = query.trim().toLowerCase();
  const all = q ? [...LANGUAGES.filter((l) => l.label.toLowerCase().startsWith(q)), ...LANGUAGES.filter((l) => !l.label.toLowerCase().startsWith(q) && l.label.toLowerCase().includes(q))] : LANGUAGES;
  // A language that is not on the list is added as typed.
  const custom = q && !full ? customLanguageKey(query, value) : null;
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  // One function for every row, so a tap redraws only the row that changed.
  const toggleRef = useRef(onToggle);
  useEffect(() => {
    toggleRef.current = onToggle;
  });
  const toggle = useCallback((key: string) => {
    tap();
    toggleRef.current(key);
  }, []);
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 }}>
        {shown.map((l) => {
          const on = value.includes(l.key);
          const closed = !on && full;
          return (
            <Press key={l.key} accessibilityRole="checkbox" accessibilityLabel={l.label} accessibilityState={{ checked: on, disabled: closed }} disabled={closed} onPress={() => onToggle(l.key)} style={[WORD, on ? CHOICE_ON : null, { opacity: closed ? 0.4 : 1 }]}>
              <Text style={[WORD_TEXT, { color: on ? color.white : color.ink }]}>{l.label}</Text>
            </Press>
          );
        })}
        <Press accessibilityRole="button" accessibilityLabel="More languages" onPress={() => setOpen(true)} style={[WORD, { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 16, backgroundColor: color.blueTint }]}>
          <Icon name="search" size={22} color={color.blueDeep} />
          <Text style={[WORD_TEXT, { color: color.blueDeep }]}>More</Text>
        </Press>
      </View>

      <Sheet open={open} onClose={close} title="Languages" footer={<Button label="Done" onPress={close} />}>
        <Field value={query} onChange={setQuery} placeholder="Search" accessibilityLabel="Search languages" autoCapitalize="none" autoCorrect={false} returnKeyType="search" left={<Icon name="search" size={22} color={color.grey3} />} style={{ marginBottom: 8 }} />
        {/* The list keeps one height, so the sheet does not jump while a name is typed. */}
        <View style={{ minHeight: 360, gap: 4 }}>
          {custom ? (
            <Press
              accessibilityRole="button"
              accessibilityLabel={`Add ${languageLabel(custom)}`}
              onPress={() => {
                onToggle(custom);
                setQuery('');
              }}
              style={ROW}
            >
              <Text numberOfLines={1} style={[ROW_TEXT, { color: color.blueDeep }]}>{languageLabel(custom)}</Text>
              <Icon name="add" size={24} weight={700} color={color.blue} />
            </Press>
          ) : null}
          {all.map((l) => {
            const on = value.includes(l.key);
            return <PickRow key={l.key} id={l.key} label={l.label} on={on} closed={!on && full} onPick={toggle} />;
          })}
        </View>
      </Sheet>
    </>
  );
}

const TOP_LANGUAGES = 10;
const WORD: ViewStyle = { height: 54, paddingHorizontal: 22, borderRadius: radius.pill, backgroundColor: color.grey1, justifyContent: 'center' };
const WORD_TEXT: TextStyle = { fontSize: 18, fontWeight: '700', letterSpacing: -0.3 };
