import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useRouter } from 'expo-router';

import { BankSetupScreen } from '../../components/creator/v2/BankSetupScreen';
import { BankConnected } from '../../components/creator/v2/settings/BankConnected';
import { Screen } from '../../components/v2';
import { toast } from '../../components/v2/Toast';
import { useAuth } from '../../lib/auth';
import { changePayoutBank, checkPayoutSetup, loadBankSetup, startPayoutSetup, type BankSetup } from '../../lib/payouts-api';
import { color } from '../../theme/v2';

/**
 * The bank: opened from Earnings, Payouts and Settings. With none yet it starts the setup straight away; with one
 * connected it says so and can change it. No ID check (owner, 2026-12-09, migration 255): Mercury takes the W-9.
 */
export default function CreatorBank() {
  const router = useRouter();
  const { profile, session } = useAuth();
  const meId = profile?.id;
  const [initial, setInitial] = useState<BankSetup | null>(null);
  /** A connected bank is being replaced: the new link is out. */
  const [changing, setChanging] = useState(false);

  useEffect(() => {
    if (!meId) return;
    let off = false;
    // Where it stands could not be read: start from the top, which is safe (a setup already done answers so).
    void loadBankSetup(meId)
      .catch((): BankSetup => 'todo')
      .then((b) => {
        if (!off) setInitial(b);
      });
    return () => {
      off = true;
    };
  }, [meId]);

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/(creator)/(tabs)'));

  if (!initial) {
    return (
      <Screen back white>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={color.grey4} />
        </View>
      </Screen>
    );
  }

  if (initial === 'done' && !changing) {
    return (
      <BankConnected
        onDone={leave}
        onChange={async () => {
          // A test setup has no bank behind it.
          if (await changePayoutBank()) setChanging(true);
          else toast.success('Test mode: no bank to change');
        }}
      />
    );
  }

  return (
    <BankSetupScreen
      initial={changing ? 'in_review' : initial}
      email={session?.user.email ?? null}
      onStart={startPayoutSetup}
      onCheck={checkPayoutSetup}
      // Only an old server asks for the ID check; there is none to run now.
      onLegal={leave}
      onDone={leave}
      onBack={leave}
    />
  );
}
