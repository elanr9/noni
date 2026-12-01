import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useRouter } from 'expo-router';

import { BankSetupScreen } from '../../components/creator/v2/BankSetupScreen';
import { Screen } from '../../components/v2';
import { useAuth } from '../../lib/auth';
import { checkPayoutSetup, loadBankSetup, startPayoutSetup, type BankSetup } from '../../lib/payouts-api';
import { color } from '../../theme/v2';

/** Connecting a bank: opened from the setup list and from Payouts, it starts the setup straight away. */
export default function CreatorBank() {
  const router = useRouter();
  const { profile, session } = useAuth();
  const meId = profile?.id;
  const [initial, setInitial] = useState<BankSetup | null>(null);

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

  return <BankSetupScreen initial={initial} email={session?.user.email ?? null} onStart={startPayoutSetup} onCheck={checkPayoutSetup} onLegal={() => router.replace('/(creator)/legal')} onDone={leave} onBack={leave} />;
}
