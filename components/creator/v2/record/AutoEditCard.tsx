// Auto edit, seen at work: a small dark card in the corner of the video with
// a feed of what is being done, one line at a time, the way an assistant
// shows its steps. The video and the timeline stay in sight and in reach. The
// server answers once, so while it works the feed follows the order the edit
// is made in on a clock; when the edit lands on the timeline its own lines
// come in one by one, and Undo puts everything back.
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';

import { color, editor } from '../../../../theme/v2';
import { Icon, Press } from '../../../v2';

const STEPS = ['Listening to your takes', 'Finding pauses and restarts', 'Choosing the cuts', 'Timing captions', 'Finishing the edit'];
const STEP_MS = 4200;
/** One line of the finished edit every this long. */
const LINE_MS = 750;
/** Lines in sight at once; older ones leave from the top. */
const ROOM = 4;

function Bar({ tall, k }: { tall: number; k: number }) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.set(withDelay(k * 110, withRepeat(withTiming(1, { duration: 460 + (k % 3) * 90, easing: Easing.inOut(Easing.quad) }), -1, true)));
  }, [v, k]);
  const style = useAnimatedStyle(() => ({ height: 4 + (tall - 4) * v.get() }));
  return <Animated.View style={[{ width: 3, borderRadius: 2, backgroundColor: editor.white }, style]} />;
}

export interface AutoEditCardProps {
  /** The edit is being made. */
  running: boolean;
  /** What the edit did, once it is on the timeline. */
  lines: string[] | null;
  /** The lines come in one by one (an edit that just ran) or are all there (opened again). */
  fresh: boolean;
  /** Only pauses were trimmed: the full edit can be tried again. */
  trimmedOnly?: boolean;
  onUndo: () => void;
  onAgain: () => void;
  onDone: () => void;
}

/** Each phase starts its own count, so working and done are two mounts of the same card. */
export function AutoEditCard(props: AutoEditCardProps) {
  return <Card key={props.running ? 'run' : 'done'} {...props} />;
}

function Card({ running, lines, fresh, trimmedOnly = false, onUndo, onAgain, onDone }: AutoEditCardProps) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), STEP_MS);
    return () => clearInterval(t);
  }, [running]);

  const total = lines?.length ?? 0;
  const [seen, setSeen] = useState(1);
  useEffect(() => {
    if (running || !fresh || total < 2) return;
    const t = setInterval(() => setSeen((n) => n + 1), LINE_MS);
    return () => clearInterval(t);
  }, [running, fresh, total]);
  const shown = fresh ? Math.min(seen, total) : total;

  const done = !running && !!lines && shown >= total;
  const feed = running ? STEPS.slice(0, step + 1).map((t, k) => ({ t, live: k === step })) : (lines ?? []).slice(0, shown).map((t) => ({ t, live: false }));
  const tail = feed.slice(-ROOM);
  const offset = feed.length - tail.length;

  return (
    <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(160)} style={{ borderRadius: 16, backgroundColor: editor.k75, paddingHorizontal: 12, paddingVertical: 10, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 20 }}>
        <Icon name="auto_awesome" size={16} color={editor.white} />
        <Text style={{ flex: 1, fontSize: 13, lineHeight: 17, fontWeight: '700', color: editor.white }}>{running ? 'Editing' : trimmedOnly ? 'Pauses trimmed' : 'Edited'}</Text>
        {running ? (
          <View style={{ height: 16, flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            {[10, 16, 8, 14].map((tall, k) => (
              <Bar key={k} tall={tall} k={k} />
            ))}
          </View>
        ) : null}
      </View>
      <View style={{ gap: 5 }}>
        {tail.map((row, k) => (
          <Animated.View key={`${running ? 's' : 'l'}${offset + k}`} entering={FadeIn.duration(220)} style={{ flexDirection: 'row', gap: 6 }}>
            <View style={{ width: 14, height: 17, alignItems: 'center', justifyContent: 'center' }}>{row.live ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: editor.white }} /> : <Icon name="check" size={14} color={color.green} />}</View>
            <Text numberOfLines={3} style={{ flex: 1, fontSize: 13, lineHeight: 17, fontWeight: '500', color: row.live ? editor.white : editor.w75 }}>
              {row.t}
            </Text>
          </Animated.View>
        ))}
      </View>
      {done ? (
        <Animated.View entering={FadeIn.duration(220)} style={{ flexDirection: 'row', gap: 6, marginTop: 2 }}>
          <Chip icon="undo" label="Undo" onPress={onUndo} />
          {!fresh || trimmedOnly ? <Chip icon="auto_awesome" label={trimmedOnly ? 'Try again' : 'Edit again'} onPress={onAgain} /> : null}
          <View style={{ flex: 1 }} />
          <Chip label="Done" solid onPress={onDone} />
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

function Chip({ icon, label, solid = false, onPress }: { icon?: 'undo' | 'auto_awesome'; label: string; solid?: boolean; onPress: () => void }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={{ height: 32, paddingHorizontal: 12, borderRadius: 999, backgroundColor: solid ? editor.white : editor.w16, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      {icon ? <Icon name={icon} size={15} color={editor.white} /> : null}
      <Text style={{ fontSize: 13, lineHeight: 17, fontWeight: '700', color: solid ? editor.black : editor.white }}>{label}</Text>
    </Press>
  );
}
