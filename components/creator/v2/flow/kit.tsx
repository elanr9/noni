// The question flow kit: one header, one page layout, one button, one field
// and one look for answers, shared by every setup flow a creator walks
// through (their profile, their legal details). A flow is one question a
// page: a big line on top, the answer under it and the button at the bottom,
// riding above the keyboard. Screens compose these pieces and never draw
// their own chrome, so the flows read as one.
import { memo, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type StyleProp, type TextInputInstance, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, radius } from '../../../../theme/v2';
import { Icon, Press, Sheet } from '../../../v2';

export const FLOW_GUTTER = 24;

export interface FlowCta {
  label: string;
  onPress: () => void;
  /** Not ready yet: grey, and it does nothing. */
  off?: boolean;
  /** Working: a spinner in place of the label, and it does nothing. */
  busy?: boolean;
}

export interface FlowScreenProps {
  /** Changes with the question, so the new one fades in. */
  step: string;
  /** Which question this is, from 1, and how many there are. Left out, the bar is hidden. */
  at?: number;
  total?: number;
  /** Left out, there is no back arrow (the closing page). */
  onBack?: () => void;
  /** A picture above the title, for a page that opens or closes a flow. */
  hero?: ReactNode;
  title: string;
  sub?: string | null;
  cta: FlowCta;
  /** Shown under the answer, in pink. */
  error?: string | null;
  /** Small print above the button. */
  note?: ReactNode;
  children?: ReactNode;
}

/** The page every question uses. The title sits at the same height on every one, so moving between them never jumps. */
export function FlowScreen({ step, at, total, onBack, hero, title, sub, cta, error, note, children }: FlowScreenProps) {
  const insets = useSafeAreaInsets();
  const share = at && total ? at / total : 0;
  const progress = useSharedValue(share);
  useEffect(() => {
    progress.set(withTiming(share, { duration: 300 }));
  }, [share, progress]);
  const bar = useAnimatedStyle(() => ({ width: `${progress.get() * 100}%` }));
  const idle = !!cta.off || !!cta.busy;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: color.card }}>
      <View style={{ paddingTop: insets.top }}>
        <View style={{ height: 52, flexDirection: 'row', alignItems: 'center', paddingLeft: 8 }}>
          {onBack ? (
            <Press accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="chevron_left" size={30} color={color.grey4} />
            </Press>
          ) : null}
          {at && total ? (
            <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: total, now: at }} style={{ flex: 1, height: 5, marginLeft: 4, marginRight: 56, borderRadius: radius.pill, backgroundColor: color.grey1, overflow: 'hidden' }}>
              <Animated.View style={[{ height: 5, borderRadius: radius.pill, backgroundColor: color.blue }, bar]} />
            </View>
          ) : null}
        </View>
      </View>

      <Animated.View key={step} entering={FadeIn.duration(160)} style={{ flex: 1 }}>
        <ScrollView alwaysBounceVertical={false} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: FLOW_GUTTER, paddingTop: 20, paddingBottom: 12 }}>
          {hero ? <View style={{ alignItems: 'center', marginTop: 12, marginBottom: 28 }}>{hero}</View> : null}
          <Text style={{ fontSize: 32, lineHeight: 37, fontWeight: '800', letterSpacing: -1.1, color: color.ink, textAlign: 'center' }}>{title}</Text>
          {sub ? <Text style={{ marginTop: 10, fontSize: 17, lineHeight: 22, fontWeight: '500', letterSpacing: -0.2, color: color.grey4, textAlign: 'center' }}>{sub}</Text> : null}
          <View style={{ marginTop: 28, flexGrow: 1 }}>
            {children}
            {error ? (
              <Animated.Text entering={FadeIn.duration(160)} accessibilityRole="alert" style={{ marginTop: 12, textAlign: 'center', fontSize: 15, fontWeight: '600', color: color.pink }}>
                {error}
              </Animated.Text>
            ) : null}
          </View>
        </ScrollView>
      </Animated.View>

      <View style={{ paddingHorizontal: FLOW_GUTTER, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 16) }}>
        {note}
        {/* A button that is not ready is grey, never a washed out blue. */}
        <Press accessibilityRole="button" accessibilityLabel={cta.label} accessibilityState={{ disabled: idle, busy: !!cta.busy }} disabled={idle} onPress={cta.onPress} style={{ height: 60, borderRadius: 20, backgroundColor: cta.off ? color.grey1 : color.blue, alignItems: 'center', justifyContent: 'center' }}>
          {cta.busy ? <ActivityIndicator color={color.white} /> : <Text style={{ fontSize: 18, fontWeight: '700', letterSpacing: -0.3, color: cta.off ? color.grey3 : color.white }}>{cta.label}</Text>}
        </Press>
      </View>
    </KeyboardAvoidingView>
  );
}

/** Every answer to tap shares one look: a soft grey fill with no outline. Picked, it turns solid blue with white on it. */
export const CHOICE: ViewStyle = { borderRadius: 18, backgroundColor: color.grey1 };
export const CHOICE_ON: ViewStyle = { backgroundColor: color.blue };

/** The round mark at the end of an answer row: a faint ring, or white with a blue check on a picked row. */
export function Tick({ on }: { on: boolean }) {
  return (
    <View style={{ width: 26, height: 26, borderRadius: radius.pill, borderWidth: on ? 0 : 2, borderColor: color.grey2, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center' }}>
      {on ? <Icon name="check" size={17} weight={700} color={color.blue} /> : null}
    </View>
  );
}

export type FieldProps = Omit<TextInputProps, 'style' | 'value' | 'onChange' | 'onChangeText'> & { value: string; onChange: (v: string) => void; left?: ReactNode; right?: ReactNode; style?: StyleProp<ViewStyle>; /** For moving to this field from the one before it. */ inputRef?: RefObject<TextInputInstance | null> };

/** The one text field: a soft grey fill, 18 type. While it is typed in it turns white with a blue line. */
export function Field({ value, onChange, left, right, multiline, style, autoFocus, inputRef, ...rest }: FieldProps) {
  const [focused, setFocused] = useState(false);
  const own = useRef<TextInputInstance>(null);
  const input = inputRef ?? own;
  // The keyboard comes up once the question has landed, so the two never move at the same time.
  useEffect(() => {
    if (!autoFocus) return;
    const t = setTimeout(() => input.current?.focus(), 260);
    return () => clearTimeout(t);
  }, [autoFocus, input]);
  return (
    <View style={[{ flexDirection: 'row', alignItems: multiline ? 'flex-start' : 'center', gap: 10, minHeight: multiline ? 156 : 66, paddingHorizontal: 18, paddingVertical: multiline ? 18 : 0, borderRadius: 18, borderWidth: 2, borderColor: focused ? color.blue : color.grey1, backgroundColor: focused ? color.card : color.grey1 }, style]}>
      {left}
      <TextInput
        {...rest}
        ref={input}
        value={value}
        onChangeText={onChange}
        multiline={multiline}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholderTextColor={color.grey3}
        selectionColor={color.blue}
        style={{ flex: 1, minWidth: 0, padding: 0, margin: 0, fontSize: 18, lineHeight: multiline ? 25 : undefined, fontWeight: '600', letterSpacing: -0.2, color: color.ink, minHeight: multiline ? 116 : undefined, textAlignVertical: multiline ? 'top' : 'center' }}
      />
      {right}
    </View>
  );
}

export const ROW: ViewStyle = { flexDirection: 'row', alignItems: 'center', height: 54, paddingHorizontal: 14, borderRadius: 14 };
export const ROW_TEXT: TextStyle = { flex: 1, fontSize: 17, fontWeight: '500', color: color.ink };

/** One line of a picking list. It only redraws when its own state changes, so a long list stays quick to tap. */
export const PickRow = memo(function PickRow({ id, label, on, closed, onPick }: { id: string; label: string; on: boolean; closed?: boolean; onPick: (id: string) => void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked: on, disabled: closed }} disabled={closed} onPress={() => onPick(id)} style={[ROW, on ? { backgroundColor: color.blueTint } : null, { opacity: closed ? 0.35 : 1 }]}>
      <Text numberOfLines={1} style={[ROW_TEXT, on ? { fontWeight: '700', color: color.blueDeep } : null]}>{label}</Text>
      {on ? <Icon name="check" size={22} weight={700} color={color.blue} /> : null}
    </Pressable>
  );
});

/** The states a creator can live in, with the code the legal record keeps. */
export const US_STATES: { code: string; name: string }[] = [
  ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'], ['CO', 'Colorado'], ['CT', 'Connecticut'], ['DE', 'Delaware'], ['DC', 'District of Columbia'], ['FL', 'Florida'],
  ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'], ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'],
  ['MD', 'Maryland'], ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'], ['NV', 'Nevada'], ['NH', 'New Hampshire'],
  ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'], ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'],
  ['SC', 'South Carolina'], ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'], ['WA', 'Washington'], ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming'],
].map(([code, name]) => ({ code, name }));

/** A saved hometown back into its city and state: "Austin, Texas". Anything else is all city. */
export function splitHometown(location: string): { city: string; state: string } {
  const cut = location.lastIndexOf(',');
  const tail = cut < 0 ? '' : location.slice(cut + 1).trim().toLowerCase();
  const state = tail ? US_STATES.find((s) => s.name.toLowerCase() === tail) : undefined;
  return state ? { city: location.slice(0, cut).trim(), state: state.name } : { city: location.trim(), state: '' };
}

/** The state picker: every state in a sheet, the one picked marked. Picking one closes it. */
export function StateSheet({ open, onClose, value, onPick }: { open: boolean; onClose: () => void; value: string; onPick: (state: { code: string; name: string }) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="State">
      <View style={{ gap: 4 }}>
        {US_STATES.map((s) => (
          <PickRow key={s.code} id={s.code} label={s.name} on={s.code === value || s.name === value} onPick={() => onPick(s)} />
        ))}
      </View>
    </Sheet>
  );
}

/** The field shaped button that opens a picker: grey with its placeholder, pale blue once something is picked. */
export function PickerField({ label, value, onPress, style }: { label: string; value: string; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={value ? `${label}, ${value}` : label} onPress={onPress} style={[CHOICE, { height: 66, flexDirection: 'row', alignItems: 'center', paddingLeft: 18, paddingRight: 10, backgroundColor: value ? color.blueTint : color.grey1 }, style]}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ flex: 1, fontSize: 18, fontWeight: '600', letterSpacing: -0.2, color: value ? color.blueDeep : color.grey3 }}>{value || label}</Text>
      <Icon name="expand_more" size={24} color={value ? color.blueDeep : color.grey4} />
    </Press>
  );
}
