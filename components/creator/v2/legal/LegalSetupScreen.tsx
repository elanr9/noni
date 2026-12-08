// A creator's ID check, done once, on the way to connecting a bank (it opens
// from Connect bank, never before: owner, 2026-12-08). It asks for nothing
// to be typed. It opens on a page that says why and that their details are
// safe, then one page that lists what Stripe's ID check asks for; starting the
// check is also their confirmation that they work as an independent
// contractor and accept the Terms. Stripe reads the legal name off the ID, and
// the flow ends on "You're verified!". The tax form (SSN, address) is taken by
// Mercury at bank setup, so none of it is asked here. Someone already verified
// who opens this again sees that they are. Data comes in as props; the route
// loads and saves.
import { useState } from 'react';
import { ActivityIndicator, Linking, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';

import { TERMS_URL, type IdentityOutcome, type IdentityStatus } from '../../../../lib/legal';
import { color, radius } from '../../../../theme/v2';
import { Celebration } from '../../../admin/v2/newbrief/Celebration';
import { Icon, type IconName } from '../../../v2';
import { CHOICE, FlowScreen } from '../flow/kit';

type Step = 'intro' | 'identity' | 'verified' | 'done';

/** What the opening page promises. Each line is true of how the details are kept: only the creator and Noni can read them, no brand ever can, and the ID photo goes to Stripe, not Noni. */
const PROMISES: { icon: IconName; line: string }[] = [
  { icon: 'lock', line: 'Private and encrypted' },
  { icon: 'block', line: 'Never shared with brands' },
  { icon: 'verified', line: 'ID checked securely by Stripe' },
];

/** What Stripe's page asks a creator in the United States for. */
const NEEDED: { icon: IconName; line: string }[] = [
  { icon: 'badge', line: 'Photo ID' },
  { icon: 'photo_camera', line: 'Face scan' },
  { icon: 'lock', line: 'Last 4 of your SSN' },
];

export interface LegalSetupScreenProps {
  identityStatus: IdentityStatus;
  /** The legal name on file, once the ID check has read it. */
  legalName?: string | null;
  /** Records the contractor confirmation and the Terms. Run before the ID check opens. */
  onAttest: () => Promise<void>;
  onVerify: () => Promise<IdentityOutcome>;
  onDone: () => void;
  onBack: () => void;
  /** Part of a longer flow (the bank comes next): where its pages sit on the bar, and what the last button says. */
  at?: number;
  total?: number;
  doneLabel?: string;
}

export function LegalSetupScreen({ identityStatus, legalName, onAttest, onVerify, onDone, onBack, at, total, doneLabel = 'Done' }: LegalSetupScreenProps) {
  const [step, setStep] = useState<Step>(identityStatus === 'verified' ? 'verified' : identityStatus === 'none' ? 'intro' : 'identity');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idState, setIdState] = useState<IdentityStatus>(identityStatus);

  const verify = async () => {
    setBusy(true);
    setError(null);
    try {
      await onAttest();
      const res = await onVerify();
      if (res.status === 'verified') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        setStep('done');
      } else if (res.status === 'unavailable') {
        setError('The ID check is not available right now. Try again soon.');
      } else if (res.status === 'pending') {
        setIdState('pending');
        setError('Still checking. Try again in a minute.');
      } else if (res.status === 'failed') {
        setIdState('failed');
        setError(res.message ?? 'The check did not pass. Try again.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The ID check is not available right now. Try again.');
    } finally {
      setBusy(false);
    }
  };

  // The end is a moment of its own: the same burst that closes every other setup in the app.
  if (step === 'done') return <Celebration big title="You're verified!" sub="" action={{ label: doneLabel, onPress: onDone }} />;

  const hero = (icon: IconName, bg: string, weight?: 700) => (
    <View style={{ width: 132, height: 132, borderRadius: radius.pill, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={weight ? 84 : 68} weight={weight} color={color.white} />
    </View>
  );

  if (step === 'verified') {
    return (
      <FlowScreen step="verified" at={at} total={total} onBack={onBack} hero={hero('verified', color.green)} title="You're verified" sub={legalName?.trim() || null} cta={{ label: doneLabel, onPress: onDone }}>
        <Lines lines={PROMISES} />
      </FlowScreen>
    );
  }

  if (step === 'intro') {
    return (
      // The title is the owner's own line.
      <FlowScreen step="intro" at={at} total={total} onBack={onBack} hero={hero('attach_money', color.green, 700)} title="Time to get everything set up so we can pay you!" cta={{ label: 'Get started', onPress: () => setStep('identity') }}>
        <Lines lines={PROMISES} />
      </FlowScreen>
    );
  }

  return (
    <FlowScreen
      step="identity"
      at={at}
      total={total}
      onBack={identityStatus === 'none' ? () => setStep('intro') : onBack}
      title={busy ? 'Checking your ID' : 'Verify your ID'}
      error={error}
      cta={{ label: idState === 'failed' || idState === 'pending' ? 'Try again' : 'Verify my ID', onPress: () => void verify(), busy }}
      note={
        busy ? null : (
          <Text style={{ marginBottom: 14, fontSize: 13, lineHeight: 18, color: color.grey4, textAlign: 'center' }}>
            By continuing I confirm I work as an independent contractor, not an employee, and I agree to the{' '}
            <Text accessibilityRole="link" onPress={() => void Linking.openURL(TERMS_URL)} style={{ textDecorationLine: 'underline' }}>
              Noni Terms
            </Text>
            .
          </Text>
        )
      }
    >
      {busy ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 96 }}>
          <ActivityIndicator size="large" color={color.blue} />
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {NEEDED.map((n) => (
            <View key={n.line} style={[CHOICE, { flexDirection: 'row', alignItems: 'center', gap: 14, height: 76, paddingLeft: 14, paddingRight: 18 }]}>
              <View style={{ width: 44, height: 44, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={n.icon} size={22} color={color.ink} />
              </View>
              <Text style={{ flex: 1, fontSize: 18, fontWeight: '700', letterSpacing: -0.2, color: color.ink }}>{n.line}</Text>
            </View>
          ))}
        </View>
      )}
    </FlowScreen>
  );
}

/** Short promises, one a line: a blue mark and a few words, no boxes. */
function Lines({ lines }: { lines: { icon: IconName; line: string }[] }) {
  return (
    <View style={{ alignSelf: 'center', gap: 18, marginTop: 4 }}>
      {lines.map((p) => (
        <View key={p.line} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Icon name={p.icon} size={26} color={color.blue} />
          <Text style={{ flexShrink: 1, fontSize: 18, fontWeight: '600', letterSpacing: -0.2, color: color.ink }}>{p.line}</Text>
        </View>
      ))}
    </View>
  );
}
