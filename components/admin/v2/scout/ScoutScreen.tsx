// Scout in the app: everyone Noni found for the company, as one long scroll
// of cards (their videos, face, handle, numbers and why they fit), with a
// filter sheet. A card opens the person in a pop up over the list: the first
// message filled in from the one template, and Send, which copies it and
// opens their messages on the platform they were found on. Nothing is sent
// for the manager: the platforms do not allow it.
import * as Clipboard from 'expo-clipboard';
import { memo, useCallback, useMemo, useState } from 'react';
import { FlatList, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  NO_FILTERS,
  SCOUT_SORTS,
  SIZE_BANDS,
  compact,
  coverSrc,
  dmUrl,
  faceSources,
  filterCount,
  lastPosted,
  messaged,
  passes,
  perWeek,
  phoneLabel,
  rankOf,
  scoutMessage,
  sortScout,
  whoFrom,
  type ScoutCreator,
  type ScoutData,
  type ScoutFilters,
  type ScoutSender,
  type ScoutSort,
  type ScoutStatus,
} from '../../../../lib/scout';
import { color, radius, shadow } from '../../../../theme/v2';
import { SocialMark } from '../../../shared/SocialMark';
import { Button, FilterButton, Icon, InstagramMark, Label, Press, Seg, Sheet, TikTokMark } from '../../../v2';
import { toast } from '../../../v2/Toast';

const SIDE = 20;
const GAP = 6;
const GREEN = '#1E9E5A';

function Glyph({ platform, size = 15 }: { platform: ScoutCreator['platform']; size?: number }) {
  return platform === 'tiktok' ? <TikTokMark size={size} color={color.ink} /> : <InstagramMark size={size} color={color.ink} />;
}

/** Their profile picture; when the platform gives none, the kept copy, then their newest video, then a letter. */
const Face = memo(function Face({ c, size }: { c: ScoutCreator; size: number }) {
  const tries = useMemo(() => faceSources(c), [c]);
  const [miss, setMiss] = useState(0);
  const src = tries[miss];
  if (!src) {
    const letter = (c.name || c.handle).replace(/[^a-z0-9]/i, '').slice(0, 1).toUpperCase() || '?';
    return (
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: size * 0.4, fontWeight: '700', color: color.blueDeep }}>{letter}</Text>
      </View>
    );
  }
  return <Image source={{ uri: src }} onError={() => setMiss((n) => n + 1)} resizeMode="cover" style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color.grey1 }} />;
});

const Cover = memo(function Cover({ url, views, width }: { url: string; views: number | null; width: number }) {
  const [broken, setBroken] = useState(false);
  const src = coverSrc(url);
  return (
    <View style={{ width, height: Math.round((width * 16) / 9), borderRadius: 12, overflow: 'hidden', backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center' }}>
      {src && !broken ? (
        <Image source={{ uri: src }} onError={() => setBroken(true)} resizeMode="cover" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      ) : (
        <Icon name="play_arrow" size={22} color={color.grey3} />
      )}
      {views !== null ? (
        <View style={{ position: 'absolute', left: 5, bottom: 5, flexDirection: 'row', alignItems: 'center', height: 20, paddingHorizontal: 7, borderRadius: radius.pill, backgroundColor: 'rgba(0,0,0,0.55)' }}>
          <Icon name="play_arrow" size={13} color={color.white} />
          <Text allowFontScaling={false} style={{ fontSize: 11.5, lineHeight: 15, fontWeight: '700', color: color.white }}>{compact(views)}</Text>
        </View>
      ) : null}
    </View>
  );
});

/** The one mark that says this person was already reached out to. */
function Messaged() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, height: 20, paddingLeft: 5, paddingRight: 8, borderRadius: radius.pill, backgroundColor: '#E4F6EC' }}>
      <Icon name="check" size={13} weight={700} color={GREEN} />
      <Text allowFontScaling={false} style={{ fontSize: 11.5, lineHeight: 15, fontWeight: '700', color: GREEN }}>Messaged</Text>
    </View>
  );
}

/** The type size at which a whole handle fits `room` points, between `min` and `max`. */
function handleSize(handle: string, room: number, max: number, min = 11): number {
  return Math.max(min, Math.min(max, Math.floor((room / ((handle.length + 1) * 0.58)) * 2) / 2));
}

function statLine(c: ScoutCreator): string {
  return [c.followers !== null ? `${compact(c.followers)} followers` : '', perWeek(c.posts_per_week) ? `${perWeek(c.posts_per_week)} a week` : ''].filter(Boolean).join('  ·  ');
}

/** A card is the person and nothing to press on it: everything to do is in the pop up. */
const Card = memo(function Card({ c, width, onOpen }: { c: ScoutCreator; width: number; onOpen: (id: string) => void }) {
  const covers = c.videos.slice(0, 3);
  const coverW = Math.floor((width - 16 - GAP * 2) / 3);
  const rank = rankOf(c);
  return (
    <Press accessibilityRole="button" accessibilityLabel={`@${c.handle}`} scaleTo={0.985} onPress={() => onOpen(c.id)} style={{ width, padding: 8, borderRadius: 22, backgroundColor: color.card, ...shadow.card }}>
      {covers.length ? (
        <View style={{ flexDirection: 'row', gap: GAP }}>
          {covers.map((v) => (
            <Cover key={v.url} url={v.url} views={v.views} width={coverW} />
          ))}
        </View>
      ) : null}
      <View style={{ paddingHorizontal: 8, paddingTop: 12, paddingBottom: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Face c={c} size={46} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Glyph platform={c.platform} />
              <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: handleSize(c.handle, width - 32 - 46 - 12 - 21 - 12 - 30 - (messaged(c) ? 86 : 0), 17), lineHeight: 22, fontWeight: '700', letterSpacing: -0.2, color: color.ink }}>@{c.handle}</Text>
              {messaged(c) ? <Messaged /> : null}
            </View>
            <Text numberOfLines={1} style={{ fontSize: 14, lineHeight: 19, fontWeight: '600', color: color.grey4 }}>{statLine(c)}</Text>
          </View>
          {rank !== null ? <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: '700', color: rank >= 80 ? GREEN : rank >= 60 ? color.blueDeep : color.grey4 }}>{rank}</Text> : null}
        </View>
        {c.why ? <Text style={{ marginTop: 10, fontSize: 15, lineHeight: 20, fontWeight: '500', color: color.grey4 }}>{c.why}</Text> : null}
      </View>
    </Press>
  );
});

function Pick({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Press accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={{ height: 40, paddingHorizontal: 16, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: on ? color.blue : color.grey1 }}>
      <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: on ? '700' : '600', color: on ? color.white : color.ink }}>{label}</Text>
    </Press>
  );
}

const field = { height: 50, paddingHorizontal: 16, borderRadius: 16, backgroundColor: color.grey1, fontSize: 16, fontWeight: '600', color: color.ink } as const;

/** The person, the message, and Send: a pop up over the list, never a new screen. */
function Person({
  c,
  draft,
  sender,
  onClose,
  onMove,
  onSaveDm,
  onSender,
}: {
  c: ScoutCreator;
  /** The template filled in for them; empty until the sender's phone is known. */
  draft: string;
  sender: ScoutSender;
  onClose: () => void;
  onMove: (status: ScoutStatus) => Promise<void>;
  onSaveDm: (dm: string) => void;
  onSender: (phone: string, title: string) => Promise<void>;
}) {
  const insets = useSafeAreaInsets();
  const { width: screen } = useWindowDimensions();
  // A message the manager changed for this person is kept. One Noni wrote before the template (those carry a {link}) is not.
  const kept = c.dm && !c.dm.includes('{link}') ? c.dm : '';
  const start = kept || draft;
  const [dm, setDm] = useState(start);
  const [sent, setSent] = useState(false);
  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState(sender.phone ? phoneLabel(sender.phone) : '');
  const [title, setTitle] = useState(sender.title);
  const [busy, setBusy] = useState(false);
  const ready = Boolean(sender.phone) && !editing;
  // On the phone the box is as tall as its words by itself. A browser's is not, so there its lines are counted.
  const perLine = Math.max(20, Math.floor((Math.min(screen, 560) - 32 - 40 - 32) / 7.9));
  const webBoxH = Platform.OS === 'web' ? 30 + 21 * dm.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / perLine)), 0) : undefined;
  const dirty = dm.trim() !== start.trim();
  const rank = rankOf(c);
  const numbers = [
    { value: c.followers !== null ? compact(c.followers) : '', label: 'Followers' },
    { value: perWeek(c.posts_per_week), label: 'A week' },
    { value: c.engagement_rate !== null ? `${c.engagement_rate}%` : '', label: 'Engaged' },
    { value: lastPosted(c.last_post_at), label: 'Last post' },
  ].filter((x) => x.value);

  const close = () => {
    if (ready && dirty) onSaveDm(dm);
    onClose();
  };
  const send = async () => {
    if (dirty) onSaveDm(dm);
    const copied = await Clipboard.setStringAsync(dm.trim()).then(() => true, () => false);
    if (!copied) {
      toast.error('Could not copy the message');
      return;
    }
    // Opening their messages is not sending: they only move once marked sent.
    setSent(true);
    // A beat with "Copied to clipboard" in sight before the other app takes the screen.
    setTimeout(() => void Linking.openURL(dmUrl(c.platform, c.handle)).catch(() => toast.error('Could not open')), 700);
  };
  const save = async () => {
    setBusy(true);
    try {
      await onSender(phone, title);
      setEditing(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save');
    }
    setBusy(false);
  };
  const move = (status: ScoutStatus) => {
    void onMove(status).then(onClose, (e: unknown) => toast.error(e instanceof Error ? e.message : 'Could not save'));
  };

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 16, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }}>
        <Pressable accessibilityLabel="Close" onPress={close} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: color.scrim }} />
        <View style={{ flexShrink: 1, width: '100%', maxWidth: 528, alignSelf: 'center', padding: 20, borderRadius: 28, backgroundColor: color.card, ...shadow.float }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Face c={c} size={64} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                <Glyph platform={c.platform} size={17} />
                <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: handleSize(c.handle, Math.min(screen, 560) - 32 - 40 - 64 - 14 - 24 - 14 - 36 - 14 - 30, 20), lineHeight: 25, fontWeight: '700', letterSpacing: -0.3, color: color.ink }}>@{c.handle}</Text>
                {rank !== null ? <Text style={{ fontSize: 16, lineHeight: 25, fontWeight: '700', color: rank >= 80 ? GREEN : rank >= 60 ? color.blueDeep : color.grey4 }}>{rank}</Text> : null}
              </View>
              {messaged(c) ? (
                <View style={{ flexDirection: 'row', marginTop: 3 }}>
                  <Messaged />
                </View>
              ) : c.name && c.name !== c.handle ? (
                <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 20, fontWeight: '600', color: color.grey4 }}>{c.name}</Text>
              ) : null}
            </View>
            <Press accessibilityRole="button" accessibilityLabel="Close" onPress={close} hitSlop={8} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' }}>
              <Icon name="close" size={20} color={color.grey4} />
            </Press>
          </View>

          {numbers.length ? (
            <View style={{ flexDirection: 'row', marginTop: 18, paddingVertical: 12, borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.grey2 }}>
              {numbers.map((x, i) => (
                <View key={x.label} style={{ flex: 1, paddingLeft: i ? 12 : 0, borderLeftWidth: i ? 1 : 0, borderColor: color.grey2 }}>
                  <Text allowFontScaling={false} style={{ fontSize: 19, lineHeight: 24, fontWeight: '700', letterSpacing: -0.3, color: color.ink }}>{x.value}</Text>
                  <Text allowFontScaling={false} numberOfLines={1} style={{ fontSize: 12, lineHeight: 16, fontWeight: '600', color: color.grey4 }}>{x.label}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {ready ? (
            <TextInput
              accessibilityLabel="Message"
              value={dm}
              onChangeText={setDm}
              multiline
              scrollEnabled={false}
              textAlignVertical="top"
              style={{ flexShrink: 1, minHeight: 120, height: webBoxH, marginTop: 16, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14, borderRadius: 20, backgroundColor: color.grey1, fontSize: 15, lineHeight: 21, fontWeight: '600', color: color.ink }}
            />
          ) : (
            // Asked once: the number creators text back, and the sender's title when they want one in the message.
            <View style={{ marginTop: 16, gap: 10 }}>
              <TextInput accessibilityLabel="Your phone" value={phone} onChangeText={setPhone} placeholder="Your phone" placeholderTextColor={color.grey3} keyboardType="phone-pad" autoFocus style={field} />
              <TextInput accessibilityLabel="Your title" value={title} onChangeText={setTitle} placeholder="Your title" placeholderTextColor={color.grey3} autoCapitalize="words" style={field} />
            </View>
          )}

          {ready && sent ? (
            <View accessibilityLiveRegion="polite" style={{ marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <Icon name="check" size={18} weight={700} color={GREEN} />
              <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: GREEN }}>Copied to clipboard</Text>
            </View>
          ) : null}

          {/* What there is to do, in the middle of the bottom edge. */}
          <View style={{ marginTop: 16, minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
            {!ready ? (
              <Button label="Save" disabled={busy || phone.replace(/\D/g, '').length < 10} onPress={() => void save()} />
            ) : sent && c.status === 'match' ? (
              <Button label="Mark sent" icon="check" onPress={() => move('contacted')} />
            ) : (
              <>
                {c.status === 'match' ? (
                  <Press accessibilityRole="button" accessibilityLabel="Skip" onPress={() => move('skipped')} hitSlop={10} style={{ position: 'absolute', left: 2 }}>
                    <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.grey3 }}>Skip</Text>
                  </Press>
                ) : null}
                <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: '700', color: color.ink }}>Send</Text>
                <Press accessibilityRole="button" accessibilityLabel={c.platform === 'tiktok' ? 'Send on TikTok' : 'Send on Instagram'} onPress={() => void send()}>
                  <SocialMark k={c.platform} size={56} round />
                </Press>
                <Press accessibilityRole="button" accessibilityLabel="Change your phone" onPress={() => setEditing(true)} hitSlop={10} style={{ position: 'absolute', right: 2 }}>
                  <Icon name="edit" size={20} color={color.grey3} />
                </Press>
              </>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export interface ScoutScreenProps {
  open: boolean;
  onClose: () => void;
  /** Null while loading. */
  data: ScoutData | null;
  failed?: boolean;
  onRetry?: () => void;
  sender: ScoutSender;
  onMove: (id: string, status: ScoutStatus) => Promise<void>;
  onSaveDm: (id: string, dm: string) => void;
  onSender: (phone: string, title: string) => Promise<void>;
  /** Dev preview only: a creator to open on load. */
  initialOpen?: string | null;
}

export function ScoutScreen({ open, onClose, data, failed = false, onRetry, sender, onMove, onSaveDm, onSender, initialOpen = null }: ScoutScreenProps) {
  const insets = useSafeAreaInsets();
  const { width: screen } = useWindowDimensions();
  const cardW = Math.min(screen, 560) - SIDE * 2;
  const [sort, setSort] = useState<ScoutSort>('best');
  const [filters, setFilters] = useState<ScoutFilters>(NO_FILTERS);
  const [filt, setFilt] = useState(false);
  const [openId, setOpenId] = useState<string | null>(initialOpen);

  const list = useMemo(() => sortScout((data?.creators ?? []).filter((c) => (c.status === 'match' || messaged(c)) && passes(c, filters)), sort), [data, filters, sort]);
  const person = openId ? ((data?.creators ?? []).find((c) => c.id === openId) ?? null) : null;
  const active = filterCount(filters) + (sort !== 'best' ? 1 : 0);
  const toggle = <K extends 'platform' | 'size' | 'gender'>(group: K, value: ScoutFilters[K][number]) =>
    setFilters((f) => {
      const cur = f[group] as string[];
      return { ...f, [group]: cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value] } as ScoutFilters;
    });
  const renderItem = useCallback(({ item }: { item: ScoutCreator }) => <Card c={item} width={cardW} onOpen={setOpenId} />, [cardW]);
  const draft = person && data && sender.phone ? scoutMessage({ creator: person, sender, pitch: data.pitch, who: whoFrom((person.run_id ? data.briefs[person.run_id] : '') || data.brief) }) : '';

  return (
    <Modal visible={open} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: color.bg, paddingTop: insets.top + 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: SIDE, paddingBottom: 12 }}>
          <Press accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={8} style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', ...shadow.card }}>
            <Icon name="close" size={22} color={color.ink} />
          </Press>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 24, lineHeight: 30, fontWeight: '700', letterSpacing: -0.4, color: color.ink }}>Scout</Text>
          </View>
          {data ? <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '600', color: color.grey4 }}>{list.length.toLocaleString('en-US')}</Text> : null}
          <FilterButton active={active} onPress={() => setFilt(true)} />
        </View>
        <FlatList
          data={list}
          keyExtractor={(c) => c.id}
          renderItem={renderItem}
          showsVerticalScrollIndicator={false}
          initialNumToRender={4}
          maxToRenderPerBatch={4}
          windowSize={7}
          removeClippedSubviews
          contentContainerStyle={{ alignItems: 'center', gap: 14, paddingTop: 4, paddingBottom: insets.bottom + 28 }}
          ListEmptyComponent={
            <View style={{ paddingVertical: 60, alignItems: 'center', gap: 14 }}>
              <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '600', color: color.grey4 }}>{failed ? 'Could not load' : !data ? 'Loading' : active ? 'No one matches' : 'No one yet'}</Text>
              {failed && onRetry ? <Button pill variant="secondary" label="Try again" onPress={onRetry} /> : null}
            </View>
          }
        />
      </View>

      <Sheet
        open={filt}
        onClose={() => setFilt(false)}
        title="Filter"
        footer={
          <>
            {active ? (
              <Button
                variant="secondary"
                label="Reset"
                onPress={() => {
                  setFilters(NO_FILTERS);
                  setSort('best');
                }}
              />
            ) : null}
            <Button label={`Show ${list.length.toLocaleString('en-US')}`} onPress={() => setFilt(false)} />
          </>
        }
      >
        <Label style={{ marginBottom: 8 }}>Sort</Label>
        <Seg options={SCOUT_SORTS} value={sort} onChange={setSort} style={{ marginBottom: 18 }} />
        <Label style={{ marginBottom: 8 }}>Platform</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 }}>
          <Pick label="TikTok" on={filters.platform.includes('tiktok')} onPress={() => toggle('platform', 'tiktok')} />
          <Pick label="Instagram" on={filters.platform.includes('instagram')} onPress={() => toggle('platform', 'instagram')} />
        </View>
        <Label style={{ marginBottom: 8 }}>Followers</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 }}>
          {SIZE_BANDS.map((b) => (
            <Pick key={b.key} label={b.label} on={filters.size.includes(b.key)} onPress={() => toggle('size', b.key)} />
          ))}
        </View>
        <Label style={{ marginBottom: 8 }}>Who</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
          <Pick label="Women" on={filters.gender.includes('female')} onPress={() => toggle('gender', 'female')} />
          <Pick label="Men" on={filters.gender.includes('male')} onPress={() => toggle('gender', 'male')} />
          <Pick label="Posted this week" on={filters.week} onPress={() => setFilters((f) => ({ ...f, week: !f.week }))} />
        </View>
      </Sheet>

      {person ? (
        <Person
          key={`${person.id}-${sender.phone}-${sender.title}`}
          c={person}
          draft={draft}
          sender={sender}
          onClose={() => setOpenId(null)}
          onMove={(status) => onMove(person.id, status)}
          onSaveDm={(dm) => onSaveDm(person.id, dm)}
          onSender={onSender}
        />
      ) : null}
    </Modal>
  );
}
