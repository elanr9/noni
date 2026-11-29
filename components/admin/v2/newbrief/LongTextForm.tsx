import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';

import { longTextPlan, type Declined, type LongTextPlan } from '../../../../lib/brief-ai';
import { LONG_TEXT_NOTES, LONG_TEXT_SECONDS, longTextPreview } from '../../../../lib/long-text';
import { toast } from '../../../v2/Toast';
import type { LongTextState, StText } from '../../../../lib/brief-library';
import { color, radius, shadow } from '../../../../theme/v2';
import { Icon, Label, Press } from '../../../v2';
import { AiFillButton, LONG_TEXT_STEPS } from './AiFillButton';
import { AiNote } from './AiNote';
import { ClipFrame, ShimmerLine } from './ClipFrame';
import type { AiState } from './GuidedForm';
import { TextOnScreenEditor } from './TextOnScreenEditor';
import { FIELD, TitleInput } from './TitleInput';

export interface LongTextFormProps {
  lt: LongTextState;
  set: (patch: Partial<LongTextState>) => void;
  ai: AiState | null;
  setAi: (a: AiState | null) => void;
  editingExisting?: boolean;
}

/** Long Text compose: title, the text on screen, notes. One 6 second clip. The text is always placed by longTextLayout. */
export function LongTextForm({ lt, set, ai, setAi, editingExisting }: LongTextFormProps) {
  const [edit, setEdit] = useState(false);
  const [declined, setDeclined] = useState<Declined | null>(null);
  const [doneKey, setDoneKey] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    const list = timers.current;
    return () => list.forEach(clearTimeout);
  }, []);
  const typed = /\S/.test(lt.title);
  const fill = async () => {
    if (!typed || ai) return;
    setDeclined(null);
    setAi({ stage: 'onScreen', i: 0, n: 2 });
    let plan: LongTextPlan | null = null;
    try {
      plan = await longTextPlan(lt.title.trim());
    } catch {
      plan = null;
    }
    if (plan?.declined) {
      setAi(null);
      setDeclined(plan.declined);
      return;
    }
    const screen = plan?.onScreen ?? '';
    if (!plan || !screen) {
      setAi(null);
      toast.error("Couldn't write the text. Check your connection and try again.", { label: 'Retry', onPress: () => void fill() });
      return;
    }
    set({ onScreen: lt.onScreen.trim() || screen, doc: null, ai: plan.ai });
    setAi({ stage: 'notes', i: 1, n: 2 });
    timers.current.push(
      setTimeout(() => {
        set({ notes: lt.notes.trim() || LONG_TEXT_NOTES });
        setAi(null);
        setDoneKey((k) => k + 1);
      }, 700),
    );
  };
  // The text lands first, then the notes; notes the manager typed stay readable.
  const pend = (k: string) => !!ai && (ai.stage === k || (k === 'notes' && !/\S/.test(lt.notes)));
  const shown: StText = longTextPreview(lt.onScreen);
  // The editor wraps the manager's own words at the render's width.
  const text: StText = { ...shown, w: 84, text: lt.onScreen };
  const W = 96;
  return (
    <>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 12, gap: 10, flexGrow: 1 }}>
        {editingExisting ? null : <Text style={{ textAlign: 'center', fontSize: 17, lineHeight: 22, fontWeight: '700', color: color.grey4 }}>Long Text post</Text>}
        {editingExisting ? null : (
          <View style={{ flexDirection: 'row' }}>
            <AiFillButton label="Fill in with AI" enabled={typed} phase={!ai ? 'idle' : ai.stage === 'notes' ? 'filling' : 'writing'} filled={1} steps={LONG_TEXT_STEPS} doneKey={doneKey} onPress={() => void fill()} fontSize={17} />
          </View>
        )}
        {declined ? <AiNote body={declined.reason} lines={declined.questions} /> : null}
        <TitleInput value={lt.title} onChange={(t) => set({ title: t })} placeholder="Title" />
        <Press onPress={() => setEdit(true)} accessibilityRole="button" style={{ backgroundColor: color.card, borderRadius: radius.card, padding: 12, flexDirection: 'row', gap: 14, alignItems: 'center', ...shadow.card }}>
          <ClipFrame width={W} height={(W * 16) / 9} radius={12} texts={lt.onScreen ? [shown] : []} />
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Label>Text on screen</Label>
            {pend('onScreen') ? (
              <ShimmerLine />
            ) : (
              <Text numberOfLines={5} style={{ fontSize: 14, lineHeight: 21, fontWeight: lt.onScreen ? '500' : '400', color: lt.onScreen ? color.ink : color.grey3 }}>
                {lt.onScreen || `${LONG_TEXT_SECONDS} seconds, one clip`}
              </Text>
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
              <Icon name="edit" size={16} color={color.blueDeep} />
              <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '700', color: color.blueDeep }}>{lt.onScreen ? 'Edit' : 'Write it'}</Text>
            </View>
          </View>
        </Press>
        {pend('notes') ? (
          <View style={[FIELD, { flex: 1, minHeight: 140, paddingVertical: 13, paddingHorizontal: 16 }]}>
            <ShimmerLine />
          </View>
        ) : (
          <TextInput
            multiline
            value={lt.notes}
            onChangeText={(t) => set({ notes: t })}
            placeholder="Notes"
            placeholderTextColor={color.grey3}
            textAlignVertical="top"
            style={[FIELD, { flex: 1, minHeight: 140, paddingVertical: 13, paddingHorizontal: 16, fontSize: 16, lineHeight: 22, color: color.ink }]}
          />
        )}
      </ScrollView>
      <TextOnScreenEditor open={edit} title={`${LONG_TEXT_SECONDS} seconds`} text={text} onChange={(t) => set({ doc: null, onScreen: t.text })} onDone={() => setEdit(false)} />
    </>
  );
}
