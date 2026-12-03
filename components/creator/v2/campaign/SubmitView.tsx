// The last step: connect the new accounts, then add a screen recording of each
// feed. The names are read from the connection, so nothing is typed. Each
// account is one card that goes from "connect" to "add recording" to ready.
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { color, radius, shadow, space } from '../../../../theme/v2';
import { Button, Chip, Icon, Press, Screen, Skeleton } from '../../../v2';
import { AccountPhoto } from '../setup/AccountPhoto';
import { SentBackNote } from '../setup/SetupParts';
import { GuideTitle } from './GuideParts';

export type SubmitAccount = {
  key: 'tiktok' | 'instagram';
  name: string;
  /** What the recording must show. */
  ask: string;
  connected: boolean;
  /** The name on the profile, as the connect screen shows it. */
  title: string | null;
  /** "@name" under it, when it differs from the title. */
  atName: string | null;
  avatar: string | null;
  recording: 'none' | 'picked' | 'uploaded';
};

export interface SubmitViewProps {
  loading?: boolean;
  accounts: SubmitAccount[];
  /** Where the review stands; null before anything was sent. */
  status: 'pending' | 'approved' | 'needs_changes' | null;
  reason?: string | null;
  /** Just sent from this screen. */
  sent?: boolean;
  onConnect: () => void;
  onPick: (key: SubmitAccount['key']) => void;
  onSubmit: () => void;
  onDone: () => void;
}

export function SubmitView({ loading = false, accounts, status, reason, sent = false, onConnect, onPick, onSubmit, onDone }: SubmitViewProps) {
  if (sent) {
    return (
      <Screen footer={<Button label="Done" onPress={onDone} />}>
        <Animated.View entering={FadeIn.duration(220)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.screen }}>
          <View style={styles.check}>
            <Icon name="check" size={48} weight={700} color={color.white} />
          </View>
          <Text style={styles.big}>Sent for review</Text>
        </Animated.View>
      </Screen>
    );
  }

  const open = status === null || status === 'needs_changes';
  const connected = accounts.every((a) => a.connected);
  const ready = connected && accounts.every((a) => a.recording !== 'none');
  const footer = loading ? undefined : !open ? (
    <Button variant="quiet" label="Done" onPress={onDone} />
  ) : !connected ? (
    <Button icon="link" label={accounts.some((a) => a.connected) ? 'Connect the other' : 'Connect accounts'} onPress={onConnect} />
  ) : (
    <Button icon="send" label="Send for review" disabled={!ready} onPress={onSubmit} />
  );

  return (
    <Screen back footer={footer}>
      <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical={false} contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <View style={{ marginTop: -16 }}>
          <GuideTitle>{status === 'pending' ? 'In review' : status === 'approved' ? 'Accounts approved' : connected ? (accounts.length === 1 ? 'Upload your feed' : 'Upload your feeds') : 'Connect your accounts'}</GuideTitle>
        </View>
        {loading ? (
          <>
            <Skeleton h={132} />
            <Skeleton h={132} />
          </>
        ) : (
          <Animated.View entering={FadeIn.duration(200)}>
            {status === 'needs_changes' && reason ? <SentBackNote reason={reason} /> : null}
            {accounts.map((a) => {
              const filled = a.recording !== 'none';
              return (
                <View key={a.key} style={styles.card}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                    <AccountPhoto platform={a.key} avatar={a.connected ? a.avatar : null} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={styles.handle}>
                        {a.connected && a.title ? a.title : a.name}
                      </Text>
                      <Text numberOfLines={1} style={styles.state}>
                        {!a.connected ? 'Not connected' : (a.atName ?? a.name)}
                      </Text>
                    </View>
                    {status === 'pending' ? <Chip small tone="amber" label="In review" /> : status === 'approved' ? <Icon name="check_circle" size={24} color={color.green} /> : null}
                  </View>
                  {open && a.connected ? (
                    <Press accessibilityRole="button" accessibilityLabel={`${a.name} screen recording, ${filled ? 'added' : 'to add'}`} onPress={() => onPick(a.key)} style={[styles.slot, filled ? { backgroundColor: color.greenTint } : null]}>
                      <Icon name={filled ? 'check_circle' : 'videocam'} size={22} color={filled ? color.green : color.blueDeep} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[styles.slotTitle, filled ? { color: color.green } : null]}>{filled ? 'Recording added' : 'Add screen recording'}</Text>
                        <Text style={styles.slotAsk}>{a.ask}</Text>
                      </View>
                      {filled ? <Text style={styles.change}>Change</Text> : <Icon name="add" size={22} weight={700} color={color.blueDeep} />}
                    </Press>
                  ) : null}
                </View>
              );
            })}
            {open && !connected && accounts.some((a) => a.key === 'instagram' && !a.connected) ? (
              <View style={styles.tip}>
                <Icon name="info" size={20} color={color.amber} />
                <Text style={styles.tipText}>Instagram connects as a Creator account. In Instagram: Settings, Account type and tools, Switch to professional account.</Text>
              </View>
            ) : null}
          </Animated.View>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  check: { width: 104, height: 104, borderRadius: radius.pill, backgroundColor: color.green, alignItems: 'center', justifyContent: 'center' },
  big: { marginTop: 28, fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.7, color: color.ink, textAlign: 'center' },
  card: { padding: 16, marginBottom: space.cardGap, borderRadius: 20, backgroundColor: color.card, ...shadow.card },
  handle: { fontSize: 18, lineHeight: 23, fontWeight: '800', letterSpacing: -0.3, color: color.ink },
  state: { marginTop: 2, fontSize: 15, lineHeight: 19, fontWeight: '500', color: color.grey4 },
  slot: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, backgroundColor: color.blueTint },
  slotTitle: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: color.blueDeep },
  slotAsk: { marginTop: 1, fontSize: 13, lineHeight: 17, fontWeight: '500', color: color.grey4 },
  change: { fontSize: 14, fontWeight: '700', color: color.green },
  tip: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: radius.card, backgroundColor: color.amberTint },
  tipText: { flex: 1, fontSize: 14, lineHeight: 19, color: color.ink },
});
