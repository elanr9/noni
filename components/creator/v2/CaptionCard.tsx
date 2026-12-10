// A post's caption for the creator: written for them the moment the post
// needs one, one tap for a different one, tap the words to type their own,
// and Copy for posting by hand. Every creator's caption is their own; the
// server writes it and checks it again before the post goes out.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import * as Clipboard from 'expo-clipboard';

import { savePostCaption, writePostCaption, type CaptionHints } from '../../../lib/post-caption';
import { color, radius, text } from '../../../theme/v2';
import { Icon, Label, Press, Skeleton, type IconName } from '../../v2';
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
  /** Every change to the words, typed or written, before they are saved. */
  onText?: (caption: string) => void;
}

function Action({ icon, label, onPress, busy = false }: { icon: IconName; label: string; onPress: () => void; busy?: boolean }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: color.grey1 }}>
      {busy ? <ActivityIndicator size="small" color={color.grey4} /> : <Icon name={icon} size={18} color={color.ink} />}
      <Text style={{ fontSize: 14, lineHeight: 18, fontWeight: '600', color: color.ink }}>{label}</Text>
    </Press>
  );
}

export function CaptionCard({ assignmentId, companyId, caption, editable, auto = false, hints, onChange, onText }: CaptionCardProps) {
  const [value, setText] = useState((caption ?? '').trim());
  const setValue = useCallback(
    (next: string) => {
      setText(next);
      onText?.(next);
    },
    [onText],
  );
  const [busy, setBusy] = useState<'first' | 'again' | null>(null);
  /** Why the last write failed. Shown in the card: a toast sits under the send sheet and is never seen. */
  const [failed, setFailed] = useState<string | null>(null);
  /** Bumped with every written caption so the new words fade in. */
  const [turn, setTurn] = useState(0);
  /** The words' own height, so the box always shows all of them. */
  const [height, setHeight] = useState(40);
  const saved = useRef(value);
  const asked = useRef(false);
  const live = useRef(true);

  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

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

  const commit = async () => {
    const next = value.trim();
    if (next === saved.current) return;
    const before = saved.current;
    saved.current = next;
    try {
      await savePostCaption(assignmentId, companyId, next);
      onChange?.(next);
    } catch {
      saved.current = before;
      setFailed('Could not save the caption. Try again.');
    }
  };

  const copy = async () => {
    await Clipboard.setStringAsync(value);
    toast.success('Caption copied');
  };

  if (!value && !editable && !busy) return null;

  return (
    <View style={{ marginBottom: 12 }}>
      <Label style={{ marginTop: 8, marginBottom: 8, marginLeft: 4 }}>Caption</Label>
      <View style={{ backgroundColor: color.card, borderRadius: radius.card, padding: 16, gap: 14, boxShadow: `inset 0 0 0 1px ${color.grey2}` }}>
        {busy === 'first' ? (
          <View style={{ gap: 8 }}>
            <Skeleton h={14} r={7} style={{ marginBottom: 0 }} />
            <Skeleton h={14} w="72%" r={7} style={{ marginBottom: 0 }} />
          </View>
        ) : editable ? (
          <Animated.View key={turn} entering={FadeIn.duration(220)} style={{ opacity: busy === 'again' ? 0.4 : 1 }}>
            <TextInput
              value={value}
              onChangeText={setValue}
              onBlur={() => void commit()}
              editable={!busy}
              multiline
              scrollEnabled={false}
              maxLength={600}
              placeholder={failed ? 'Tap New caption' : 'Your caption'}
              placeholderTextColor={color.grey3}
              accessibilityLabel="Caption"
              onContentSizeChange={(e) => setHeight(Math.ceil(e.nativeEvent.contentSize.height))}
              style={[text.body, { padding: 0, margin: 0, minHeight: 40, height: Math.max(40, height), textAlignVertical: 'top' }]}
            />
          </Animated.View>
        ) : (
          <Text selectable style={text.body}>
            {value}
          </Text>
        )}
        {failed && !busy ? (
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
            <Icon name="error" size={18} color={color.pink} />
            <Text style={[text.meta, { flex: 1, color: color.ink }]}>{failed}</Text>
          </View>
        ) : null}
        {busy === 'first' ? null : (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {editable ? <Action icon="auto_awesome" label="New caption" busy={busy === 'again'} onPress={() => void write(true)} /> : null}
            {value ? <Action icon="content_copy" label="Copy" onPress={() => void copy()} /> : null}
          </View>
        )}
      </View>
    </View>
  );
}
