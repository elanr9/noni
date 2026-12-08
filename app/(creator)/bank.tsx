import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useRouter } from 'expo-router';

import { BankSetupScreen } from '../../components/creator/v2/BankSetupScreen';
import { LegalSetupScreen } from '../../components/creator/v2/legal/LegalSetupScreen';
import { BankConnected } from '../../components/creator/v2/settings/BankConnected';
import { Screen } from '../../components/v2';
import { toast } from '../../components/v2/Toast';
import { useAuth } from '../../lib/auth';
import { attestLegal, loadLegalStatus, runIdentityCheck, type IdentityStatus } from '../../lib/legal';
import { changePayoutBank, checkPayoutSetup, loadBankSetup, startPayoutSetup, type BankSetup } from '../../lib/payouts-api';
import { color } from '../../theme/v2';

/**
 * The bank: opened from Earnings, Payouts and Settings. With none yet it starts the setup straight away; with one
 * connected it says so and can change it. The ID check lives here and nowhere earlier (owner, 2026-12-08): a creator
 * who has not passed it does it first, on the same bar, and lands in the bank setup the moment it passes.
 */
export default function CreatorBank() {
  const router = useRouter();
  const { profile, session } = useAuth();
  const meId = profile?.id;
  const [initial, setInitial] = useState<BankSetup | null>(null);
  /** A connected bank is being replaced: the new link is out. */
  const [changing, setChanging] = useState(false);
  /** The ID check still to pass before the bank, with where it stands. Null once passed (or not asked for). */
  const [identity, setIdentity] = useState<IdentityStatus | null>(null);
  /** The ID check was done in this visit, so the bank's pages carry on its bar. */
  const [viaId, setViaId] = useState(false);

  useEffect(() => {
    if (!meId) return;
    let off = false;
    // Where it stands could not be read: start from the top, which is safe (a setup already done answers so).
    // The ID check could not be read: on to the bank, and the server says so if it is still owed.
    void Promise.all([loadBankSetup(meId).catch((): BankSetup => 'todo'), loadLegalStatus().catch(() => null)]).then(([b, legal]) => {
      if (off) return;
      if (b === 'todo' && legal && !legal.identityReady) {
        setIdentity(legal.identityStatus);
        setViaId(true);
      }
      setInitial(b);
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

  if (identity !== null && !changing) {
    return <LegalSetupScreen identityStatus={identity} onAttest={attestLegal} onVerify={runIdentityCheck} onDone={() => setIdentity(null)} onBack={leave} at={1} total={2} doneLabel="Connect bank" />;
  }

  return (
    <BankSetupScreen
      // Keyed, so the setup starts fresh once the ID check is behind it.
      key={viaId ? 'after-id' : 'bank'}
      initial={changing ? 'in_review' : initial}
      email={session?.user.email ?? null}
      onStart={startPayoutSetup}
      onCheck={checkPayoutSetup}
      onLegal={() => {
        setViaId(true);
        setIdentity('none');
      }}
      onDone={leave}
      onBack={leave}
      at={viaId ? 2 : undefined}
      total={viaId ? 2 : undefined}
    />
  );
}
