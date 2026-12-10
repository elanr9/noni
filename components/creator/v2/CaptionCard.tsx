// A post's caption for the creator: the words, then its hashtags as one line of chips that slides sideways.
// It is written ahead of time (the editor asks as it opens), so the send
// sheet shows it at once. The words can be typed over, a hashtag taken off
// or added, a different caption asked for in one tap, and Copy is there for
// posting by hand. Every creator's caption is their own; the server writes
// it and checks it again before the post goes out.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import * as Clipboard from 'expo-clipboard';

import { cleanTag, joinCaption, knownCaption, MAX_TAGS, savePostCaption, splitCaption, writePostCaption, type CaptionHints } from '../../../lib/post-caption';
import { color, radius, text } from '../../../theme/v2';
import { Icon, Press, Skeleton, tap, type IconName } from '../../v2';
import { toast } from '../../v2/Toast';

export interface CaptionCardProps {
  assignmentId: string;
  companyId: string;
  /** The caption the post has now; null or empty when it has none. */
  caption: string | null | undefined;
  /** The creator may still change it: a new one, or their own words. */
  editable: boolean;
  /** Write one right away when the post has none. */
  auto?: boolean;
  /** What the post says when it is not saved yet (the open editor). */
  hints?: () => CaptionHints;
  onChange?: (caption: string) => void;
  /** Every change to the caption, typed or written, before it is saved. */
  onText?: (caption: string) => void;
}

function Round({ icon, label, onPress, busy = false }: { icon: IconName; label: string; onPress: () => void; busy?: boolean }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={onPress} hitSlop={6} style={{ width: 34, height: 34, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center' }}>
      {busy ? <ActivityIndicator size="small" color={color.grey4} /> : <Icon name={icon} size={18} color={color.ink} />}
    </Press>
  );
}

const CHIP = { height: 28, borderRadius: radius.pill, backgroundColor: color.card, flexDirection: 'row', alignItems: 'center' } as const;
const CHIP_TEXT = { fontSize: 13, lineHeight: 17, fontWeight: '600', color: color.ink } as const;

export function CaptionCard({ assignmentId, companyId, caption, editable, auto = false, hints, onChange, onText }: CaptionCardProps) {
  const [value, setText] = useState(() => (caption ?? '').trim() || knownCaption(assignmentId));
  const setValue = useCallback(
    (next: string) => {
      setText(next);
      onText?.(next);
    },
    [onText],
  );
  const { body: tidy, tags } = useMemo(() => splitCaption(value), [value]);
  // The words exactly as they are being typed. The saved caption is tidied (its ends trimmed, doubled spaces made
  // one), and showing that tidied text back in the box ate every space the moment it was typed.
  const [typing, setTyping] = useState<string | null>(null);
  const body = typing ?? tidy;
  const [busy, setBusy] = useState<'first' | 'again' | null>(null);
  /** Why the last write failed. Shown in the card: a toast sits under the send sheet and is never seen. */
  const [failed, setFailed] = useState<string | null>(null);
  /** Bumped with every written caption so the new words fade in. */
  const [turn, setTurn] = useState(0);
  /** A hashtag being typed in, or null. */
  const [adding, setAdding] = useState<string | null>(null);
  const saved = useRef(value);
  const asked = useRef(false);
  const live = useRef(true);

  useEffect(() => {
    // A caption written ahead of time is already the post's: the screen that holds the post hears of it.
    if (value && !(caption ?? '').trim()) {
      onText?.(value);
      onChange?.(value);
    }
    return () => {
      live.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The post's caption changed under the card (a refresh, another phone) and nothing is being typed.
  useEffect(() => {
    const next = (caption ?? '').trim();
    if (next && next !== saved.current && value === saved.current) {
      saved.current = next;
      setValue(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caption]);

  const write = useCallback(
    async (again: boolean) => {
      setBusy(again ? 'again' : 'first');
      setFailed(null);
      try {
        const next = await writePostCaption(assignmentId, { again, hints: hints?.() });
        if (!live.current) return;
        saved.current = next;
        setTyping(null);
        setValue(next);
        setTurn((t) => t + 1);
        onChange?.(next);
      } catch (e) {
        if (!live.current) return;
        setFailed(e instanceof Error && e.message ? e.message : 'Could not write a caption. Try again.');
      } finally {
        if (live.current) setBusy(null);
      }
    },
    [assignmentId, hints, onChange, setValue],
  );

  useEffect(() => {
    if (!auto || asked.current || value) return;
    asked.current = true;
    void write(false);
  }, [auto, value, write]);

  /** Saves what the card holds now, or `next` when a hashtag was just changed. */
  const commit = async (next = value) => {
    const want = next.trim();
    if (want === saved.current) return;
    const before = saved.current;
    saved.current = want;
    try {
      await savePostCaption(assignmentId, companyId, want);
      onChange?.(want);
      setFailed(null);
    } catch {
      saved.current = before;
      setFailed('Could not save the caption. Try again.');
    }
  };

  const setTags = (next: string[]) => {
    const whole = joinCaption(tidy, next);
    setValue(whole);
    void commit(whole);
  };
  const addTag = () => {
    const t = cleanTag(adding ?? '');
    setAdding(null);
    if (t && !tags.includes(t) && tags.length < MAX_TAGS) setTags([...tags, t]);
  };

  const copy = async () => {
    await Clipboard.setStringAsync(value);
    toast.success('Caption copied');
  };

  if (!value && !editable && !busy) return null;

  return (
    <View style={{ marginBottom: 12, backgroundColor: color.grey1, borderRadius: 20, padding: 14, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34 }}>
        <Text style={{ flex: 1, fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.ink }}>Caption</Text>
        {busy === 'first' ? null : (
          <>
            {editable ? <Round icon="auto_awesome" label="New caption" busy={busy === 'again'} onPress={() => (tap(), void write(true))} /> : null}
            {value ? <Round icon="content_copy" label="Copy caption" onPress={() => void copy()} /> : null}
          </>
        )}
      </View>

      {busy === 'first' ? (
        <View style={{ gap: 8 }}>
          <Skeleton h={14} r={7} style={{ marginBottom: 0 }} />
          <Skeleton h={14} w="72%" r={7} style={{ marginBottom: 0 }} />
        </View>
      ) : editable ? (
        <Animated.View key={turn} entering={FadeIn.duration(220)} style={{ opacity: busy === 'again' ? 0.4 : 1 }}>
          {/* The same words, unseen, lay the box out: it is always as tall as the whole caption, so no line is ever
              cut off (a height the field reported for itself came late and hid the last line). */}
          <Text aria-hidden style={[text.body, { minHeight: 40, opacity: 0 }]}>
            {body ? `${body}${body.endsWith('\n') ? ' ' : ''}` : ' '}
          </Text>
          <TextInput
            value={body}
            onChangeText={(t) => {
              setTyping(t);
              setValue(joinCaption(t, tags));
            }}
            onBlur={() => {
              setTyping(null);
              void commit();
            }}
            editable={!busy}
            multiline
            scrollEnabled={false}
            maxLength={500}
            placeholder={failed ? 'Tap the star for a caption' : 'Your caption'}
            placeholderTextColor={color.grey3}
            accessibilityLabel="Caption"
            style={[text.body, { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, padding: 0, margin: 0, textAlignVertical: 'top' }]}
          />
        </Animated.View>
      ) : (
        <Text selectable style={text.body}>
          {body}
        </Text>
      )}

      {failed && !busy ? (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <Icon name="error" size={18} color={color.pink} />
          <Text style={[text.meta, { flex: 1, color: color.ink }]}>{failed}</Text>
        </View>
      ) : null}

      {busy === 'first' ? (
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {[64, 88, 72].map((w, i) => (
            <Skeleton key={i} h={28} w={w} r={14} style={{ marginBottom: 0 }} />
          ))}
        </View>
      ) : tags.length > 0 || editable ? (
        // The hashtags, each its own chip: a tap on one takes it off, the plus adds one.
        <Animated.View key={`t${turn}`} entering={FadeIn.duration(220)} style={{ marginHorizontal: -14, opacity: busy === 'again' ? 0.4 : 1 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6, paddingHorizontal: 14, alignItems: 'center' }}>
          {tags.map((t) =>
            editable ? (
              <Press key={t} accessibilityRole="button" accessibilityLabel={`Remove hashtag ${t}`} disabled={!!busy} onPress={() => (tap(), setTags(tags.filter((x) => x !== t)))} style={[CHIP, { paddingLeft: 10, paddingRight: 6, gap: 3 }]}>
                <Text numberOfLines={1} style={CHIP_TEXT}>#{t}</Text>
                <Icon name="close" size={13} color={color.grey3} />
              </Press>
            ) : (
              <View key={t} style={[CHIP, { paddingHorizontal: 12 }]}>
                <Text numberOfLines={1} style={CHIP_TEXT}>#{t}</Text>
              </View>
            ),
          )}
          {!editable || tags.length >= MAX_TAGS ? null : adding !== null ? (
            <View style={[CHIP, { paddingLeft: 12, paddingRight: 12 }]}>
              <Text style={[CHIP_TEXT, { color: color.grey3 }]}>#</Text>
              <TextInput
                value={adding}
                onChangeText={(t) => setAdding(t.replace(/\s/g, ''))}
                onSubmitEditing={addTag}
                onBlur={addTag}
                autoFocus
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                maxLength={30}
                accessibilityLabel="New hashtag"
                style={[CHIP_TEXT, { minWidth: 70, padding: 0, margin: 0, height: 28 }]}
              />
            </View>
          ) : (
            <Press accessibilityRole="button" accessibilityLabel="Add a hashtag" disabled={!!busy} onPress={() => (tap(), setAdding(''))} style={[CHIP, { paddingLeft: 8, paddingRight: 12, gap: 2, backgroundColor: color.blueTint }]}>
              <Icon name="add" size={16} weight={700} color={color.blueDeep} />
              <Text style={[CHIP_TEXT, { color: color.blueDeep }]}>Hashtag</Text>
            </Press>
          )}
          </ScrollView>
        </Animated.View>
      ) : null}
    </View>
  );
}
