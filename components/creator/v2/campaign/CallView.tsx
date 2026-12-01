// Book the call with the Noni team: one picture, one title, one button. Picking
// a time opens the team's calendar; coming back booked turns the screen green.
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { color, radius, shadow, space } from '../../../../theme/v2';
import { Button, Icon, Press, Screen } from '../../../v2';

export type CallState = 'todo' | 'tried' | 'booked';

const TIMES = ['10:00', '10:30', '11:00'];

/** A slice of a calendar with one time picked. */
function Calendar() {
  return (
    <View style={styles.cal}>
      <View style={styles.calHead}>
        <Icon name="calendar_today" size={18} color={color.purple} />
        <Text style={styles.calHeadLabel}>30 min</Text>
      </View>
      <View style={{ padding: 12, gap: 8 }}>
        {TIMES.map((t, i) => (
          <View key={t} style={[styles.time, i === 1 ? { backgroundColor: color.blue } : null]}>
            <Text style={[styles.timeLabel, i === 1 ? { color: color.white } : null]}>{t}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function CallView({ state, busy = false, onPick, onAlready, onDone }: { state: CallState; busy?: boolean; onPick: () => void; onAlready: () => void; onDone: () => void }) {
  const booked = state === 'booked';
  return (
    <Screen back footer={booked ? <Button label="Done" onPress={onDone} /> : <Button icon="calendar_today" label={busy ? 'Opening' : 'Pick a time'} disabled={busy} onPress={onPick} />}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.screen, paddingBottom: 24 }}>
        {booked ? (
          <Animated.View key="booked" entering={FadeIn.duration(220)} style={{ alignItems: 'center' }}>
            <View style={styles.check}>
              <Icon name="check" size={48} weight={700} color={color.white} />
            </View>
            <Text style={styles.title}>{"You're booked"}</Text>
            <Text style={styles.meta}>The invite is in your email</Text>
          </Animated.View>
        ) : (
          <View style={{ alignItems: 'center' }}>
            <Calendar />
            <Text style={styles.title}>Book your call</Text>
            <Text style={styles.meta}>30 minutes with the Noni team</Text>
            {state === 'tried' ? (
              <Press accessibilityRole="button" accessibilityLabel="I already booked" onPress={onAlready} hitSlop={8} style={{ marginTop: 20, minHeight: 40, justifyContent: 'center' }}>
                <Text style={{ fontSize: 15, fontWeight: '700', color: color.blueDeep }}>I already booked</Text>
              </Press>
            ) : null}
          </View>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  cal: { width: 188, borderRadius: 24, backgroundColor: color.card, overflow: 'hidden', ...shadow.card },
  calHead: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: color.purpleTint },
  calHeadLabel: { fontSize: 15, fontWeight: '800', color: color.purple },
  time: { height: 40, borderRadius: radius.pill, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center' },
  timeLabel: { fontSize: 16, fontWeight: '700', color: color.ink, fontVariant: ['tabular-nums'] },
  check: { width: 104, height: 104, borderRadius: radius.pill, backgroundColor: color.green, alignItems: 'center', justifyContent: 'center' },
  title: { marginTop: 28, fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.7, color: color.ink, textAlign: 'center' },
  meta: { marginTop: 6, fontSize: 16, lineHeight: 22, fontWeight: '500', color: color.grey4, textAlign: 'center' },
});
