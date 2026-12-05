// Changing one part of the profile, from the profile itself: the hometown, the
// bio, the languages, the interests, one social account or a video. One sheet,
// one thing in it, Save at the bottom. Nothing here is the sign up flow.
import { useState, type ReactNode } from 'react';
import { Keyboard, Text, View } from 'react-native';

import { LANGUAGES, MAX_LANGUAGES, MAX_NICHES, MAX_VIDEOS, NICHES, bareHandle, customLanguageKey, languageLabel, type CreatorResume, type PortfolioLink } from '../../../../lib/marketplace';
import { cleanVideoLink, isVideoLink, resolveVideoLink } from '../../../../lib/video-thumb';
import { color } from '../../../../theme/v2';
import { MAX_BIO, NICHE_ICON, SOCIALS, cleanHandle, type ResumePatch, type Social } from '../../../marketplace/ResumeEditor';
import { SocialMark } from '../../../shared/SocialMark';
import { Button, Icon, Press, Sheet, tap } from '../../../v2';
import { VideoLinkField } from './VideoLinkField';
import { CHOICE, CHOICE_ON, Field, PickRow, PickerField, ROW, ROW_TEXT, US_STATES, splitHometown } from '../flow/kit';

/** What the sheet is changing. `account` picks which social to add; a social's own key edits its username. */
export type EditTarget = 'hometown' | 'bio' | 'languages' | 'interests' | 'account' | 'video' | Social;

const INTERESTS = NICHES.filter((n) => n.key !== 'other');
const social = (t: EditTarget | null) => SOCIALS.find((s) => s.key === t);

/** The videos on the profile, as they are saved. */
export function profileVideos(r: CreatorResume | null | undefined): PortfolioLink[] {
  return (r?.portfolio ?? []).filter((v) => isVideoLink(v.url)).slice(0, MAX_VIDEOS);
}

export function ProfileEditSheet({ target, onTarget, resume, save }: { target: EditTarget | null; onTarget: (t: EditTarget | null) => void; resume: CreatorResume | null; save: (patch: ResumePatch) => Promise<void> }) {
  // The last thing opened stays drawn while the sheet slides away.
  const [shown, setShown] = useState<EditTarget | null>(target);
  const [prev, setPrev] = useState<EditTarget | null>(null);
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [pickingState, setPickingState] = useState(false);
  const [bio, setBio] = useState('');
  const [list, setList] = useState<string[]>([]);
  const [handle, setHandle] = useState('');
  const [link, setLink] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (target !== prev) {
    setPrev(target);
    if (target) {
      const home = splitHometown(resume?.location ?? '');
      const s = social(target);
      setShown(target);
      setCity(home.city);
      setState(home.state);
      setPickingState(false);
      setBio((resume?.bio ?? '').slice(0, MAX_BIO));
      setList(target === 'languages' ? (resume?.languages ?? []) : (resume?.niches ?? []).filter((n) => n !== 'other').slice(0, MAX_NICHES));
      setHandle(s ? (bareHandle(resume?.[s.key]) ?? '') : '');
      setLink('');
      setQuery('');
      setError(null);
    }
  }

  const close = () => {
    if (busy) return;
    Keyboard.dismiss();
    onTarget(null);
  };

  const run = async (patch: ResumePatch) => {
    setBusy(true);
    setError(null);
    try {
      await save(patch);
      tap();
      Keyboard.dismiss();
      onTarget(null);
    } catch {
      setError('Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const toggle = (key: string, max: number) => {
    tap();
    setList((cur) => (cur.includes(key) ? cur.filter((x) => x !== key) : cur.length < max ? [...cur, key] : cur));
  };

  const videos = profileVideos(resume);
  const addVideo = async (raw: string) => {
    if (busy) return;
    setBusy(true);
    // A share link is followed to the post it stands for, so the post itself is what is saved.
    const url = await resolveVideoLink(raw);
    setBusy(false);
    if (!url) return setError(raw.trim() ? 'That is not a video link' : 'Copy a video link first');
    if (videos.some((v) => cleanVideoLink(v.url) === url)) return setError('Already added');
    void run({ portfolio: [...videos, { url }] });
  };

  const k = shown;
  const s = social(k);
  let title = '';
  let body: ReactNode = null;
  let footer: ReactNode = null;

  if (k === 'hometown' && pickingState) {
    title = 'State';
    body = (
      <View style={{ gap: 4 }}>
        {US_STATES.map((st) => (
          <PickRow
            key={st.code}
            id={st.code}
            label={st.name}
            on={st.name === state}
            onPick={() => {
              tap();
              setState(st.name);
              setPickingState(false);
            }}
          />
        ))}
      </View>
    );
  } else if (k === 'hometown') {
    title = 'Hometown';
    const location = [city.trim().replace(/,+$/, ''), state].filter(Boolean).join(', ');
    body = (
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Field value={city} onChange={setCity} placeholder="City" accessibilityLabel="City" autoFocus={!city} maxLength={60} autoCapitalize="words" autoCorrect={false} textContentType="addressCity" returnKeyType="done" style={{ flex: 1 }} />
        <PickerField
          label="State"
          value={state}
          onPress={() => {
            Keyboard.dismiss();
            setPickingState(true);
          }}
          style={{ width: 150 }}
        />
      </View>
    );
    footer = <Button label="Save" disabled={busy || !city.trim() || !state} onPress={() => void run({ location })} />;
  } else if (k === 'bio') {
    title = 'Bio';
    body = (
      <>
        <Field value={bio} onChange={(v) => setBio(v.replace(/\n+/g, ' ').slice(0, MAX_BIO))} placeholder="College soccer player, fitness and study content" accessibilityLabel="Bio" autoFocus multiline maxLength={MAX_BIO} submitBehavior="blurAndSubmit" returnKeyType="done" />
        <Text style={{ marginTop: 8, alignSelf: 'flex-end', fontSize: 14, fontWeight: '600', color: bio.length >= MAX_BIO ? color.pink : color.grey3, fontVariant: ['tabular-nums'] }}>{`${MAX_BIO - bio.length} left`}</Text>
      </>
    );
    footer = <Button label="Save" disabled={busy || !bio.trim()} onPress={() => void run({ bio: bio.trim() })} />;
  } else if (k === 'languages') {
    title = 'Languages';
    const full = list.length >= MAX_LANGUAGES;
    const q = query.trim().toLowerCase();
    // One they typed in themselves leads the list, so it can be taken off again.
    const own = list.filter((key) => !LANGUAGES.some((l) => l.key === key)).map((key) => ({ key, label: languageLabel(key) }));
    const every = [...own, ...LANGUAGES];
    const rows = q ? [...every.filter((l) => l.label.toLowerCase().startsWith(q)), ...every.filter((l) => !l.label.toLowerCase().startsWith(q) && l.label.toLowerCase().includes(q))] : every;
    const custom = q && !full ? customLanguageKey(query, list) : null;
    body = (
      <>
        <Field value={query} onChange={setQuery} placeholder="Search" accessibilityLabel="Search languages" autoCapitalize="none" autoCorrect={false} returnKeyType="search" left={<Icon name="search" size={22} color={color.grey3} />} style={{ marginBottom: 8 }} />
        {/* The list keeps one height, so the sheet does not jump while a name is typed. */}
        <View style={{ minHeight: 360, gap: 4 }}>
          {custom ? (
            <Press
              accessibilityRole="button"
              accessibilityLabel={`Add ${languageLabel(custom)}`}
              onPress={() => {
                toggle(custom, MAX_LANGUAGES);
                setQuery('');
              }}
              style={ROW}
            >
              <Text numberOfLines={1} style={[ROW_TEXT, { color: color.blueDeep }]}>
                {languageLabel(custom)}
              </Text>
              <Icon name="add" size={24} weight={700} color={color.blue} />
            </Press>
          ) : null}
          {rows.map((l) => {
            const on = list.includes(l.key);
            return <PickRow key={l.key} id={l.key} label={l.label} on={on} closed={!on && full} onPick={(id) => toggle(id, MAX_LANGUAGES)} />;
          })}
        </View>
      </>
    );
    footer = <Button label="Save" disabled={busy || list.length === 0} onPress={() => void run({ languages: list })} />;
  } else if (k === 'interests') {
    title = 'Interests';
    body = (
      <View style={{ gap: 8 }}>
        {[0, 3, 6, 9, 12].map((from) => (
          <View key={from} style={{ flexDirection: 'row', gap: 8 }}>
            {INTERESTS.slice(from, from + 3).map((n) => {
              const on = list.includes(n.key);
              // Five picked: the rest step back until one is let go.
              const closed = !on && list.length >= MAX_NICHES;
              return (
                <Press key={n.key} accessibilityRole="checkbox" accessibilityLabel={n.label} accessibilityState={{ checked: on, disabled: closed }} disabled={closed} onPress={() => toggle(n.key, MAX_NICHES)} style={[CHOICE, on ? CHOICE_ON : null, { flex: 1, height: 76, alignItems: 'center', justifyContent: 'center', gap: 6, opacity: closed ? 0.4 : 1 }]}>
                  <Icon name={NICHE_ICON[n.key]} size={26} color={on ? color.white : color.ink} />
                  <Text numberOfLines={1} style={{ alignSelf: 'stretch', textAlign: 'center', paddingHorizontal: 2, fontSize: 14, lineHeight: 18, fontWeight: '700', letterSpacing: -0.3, color: on ? color.white : color.ink }}>
                    {n.label}
                  </Text>
                </Press>
              );
            })}
          </View>
        ))}
      </View>
    );
    footer = <Button label="Save" disabled={busy || list.length === 0} onPress={() => void run({ niches: list })} />;
  } else if (k === 'account') {
    title = 'Add account';
    body = (
      <View style={{ gap: 8 }}>
        {SOCIALS.filter((x) => !bareHandle(resume?.[x.key])).map((x) => (
          <Press key={x.key} accessibilityRole="button" accessibilityLabel={x.name} onPress={() => onTarget(x.key)} style={[CHOICE, { height: 64, flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 14, paddingRight: 12 }]}>
            <SocialMark k={x.key} size={38} round />
            <Text style={{ flex: 1, fontSize: 18, fontWeight: '700', letterSpacing: -0.3, color: color.ink }}>{x.name}</Text>
            <Icon name="chevron_right" size={24} color={color.grey3} />
          </Press>
        ))}
      </View>
    );
  } else if (s) {
    title = s.name;
    const saved = bareHandle(resume?.[s.key]) ?? '';
    const next = cleanHandle(handle);
    // A campaign posts to TikTok or Instagram, so one of the two stays.
    const other = s.key === 'instagram' ? resume?.tiktok : s.key === 'tiktok' ? resume?.instagram : 'kept';
    const remove = () => {
      if (!bareHandle(other)) return setError('Keep Instagram or TikTok');
      const gone: Record<string, null> = { [s.key]: null };
      if (s.key === 'instagram' || s.key === 'tiktok' || s.key === 'youtube') gone[`${s.key}_followers`] = null;
      void run(gone as ResumePatch);
    };
    body = (
      <Field
        value={handle}
        onChange={(v) => {
          setError(null);
          setHandle(cleanHandle(v));
        }}
        placeholder={s.placeholder}
        accessibilityLabel={`${s.name} username`}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        returnKeyType="done"
        left={
          <>
            <SocialMark k={s.key} size={30} round />
            <Text style={{ marginLeft: 4, marginRight: s.lead === '@' ? -6 : -10, fontSize: 18, fontWeight: '600', letterSpacing: -0.2, color: color.grey3 }}>{s.lead}</Text>
          </>
        }
      />
    );
    footer = (
      <>
        {saved ? <Button label="Remove" variant="quiet" disabled={busy} onPress={remove} /> : null}
        <Button label="Save" disabled={busy || !next || next === saved} onPress={() => void run({ [s.key]: next } as ResumePatch)} />
      </>
    );
  } else if (k === 'video') {
    title = 'Add video';
    body = (
      <VideoLinkField
        value={link}
        onChange={(v) => {
          setError(null);
          setLink(v);
        }}
        onPaste={(text) => void addVideo(text)}
        onSubmit={() => (link.trim() ? void addVideo(link) : undefined)}
      />
    );
    // Add is only there for a link that was typed.
    footer = link.trim() ? <Button label="Add" disabled={busy} onPress={() => void addVideo(link)} /> : null;
  }

  return (
    <Sheet open={target !== null} onClose={close} title={title} footer={footer}>
      <View key={`${k}${pickingState ? ':state' : ''}`}>{body}</View>
      {error ? (
        <Text accessibilityRole="alert" style={{ marginTop: 10, fontSize: 15, fontWeight: '600', color: color.pink }}>
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}
