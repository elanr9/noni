import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';

import { LoadingScreen } from '../../components/Screen';
import { Screen } from '../../components/layout/Screen';
import { Button } from '../../components/ui/Button';
import { Wordmark } from '../../components/ui/Wordmark';
import { applyState, getStartedName, guestId } from '../../lib/apply-chat';
import { useAuth } from '../../lib/auth';
import { color, space, type } from '../../theme/tokens';

/**
 * A session exists but there is no profile: no invite matched the email and
 * they have not finished the Get Started chat. A creator starts (or picks up)
 * that chat from here; an invited manager signs out and retries with the
 * account their invite was sent to.
 * Sign in with Apple's "Hide My Email" gives a private relay address that can
 * never match an invite, so that case gets its own explanation.
 */
export default function InviteRequiredScreen() {
  const { session, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const userId = session?.user?.id;

  // Half way through the Get Started chat: straight back into it.
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void applyState()
      .then((state) => {
        if (!alive) return;
        if (getStartedName() || guestId() || state.status === 'draft' || state.status === 'approved') router.replace('/(auth)/get-started');
        else setChecked(true);
      })
      .catch(() => {
        if (alive) setChecked(true);
      });
    return () => {
      alive = false;
    };
  }, [userId]);
  const email = session?.user?.email ?? 'this account';
  const provider = session?.user?.app_metadata?.provider;
  const hiddenAppleEmail = /@privaterelay\.appleid\.com$/i.test(email);

  async function handleSwitch() {
    setBusy(true);
    try {
      await signOut();
    } finally {
      setBusy(false);
      router.replace('/(auth)/login');
    }
  }

  if (userId && !checked) return <LoadingScreen />;

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']} contentStyle={styles.content}>
      <View style={styles.hero}>
        <Wordmark size={type.size.titleXl} />
        <Text style={styles.headline}>Not on Noni yet</Text>
        {hiddenAppleEmail ? (
          <Text style={styles.body}>
            You signed in with Apple and chose Hide My Email, so Noni received a
            private relay address instead of the email your invite was sent to.
            Sign in with Google using that email instead, or ask your company
            admin to re-invite you at {email}. To share your real email with
            Apple, remove Noni under Settings, Apple Account, Sign in with
            Apple, then sign in again and choose Share My Email.
          </Text>
        ) : (
          <Text style={styles.body}>
            No Noni account for {email}.
            {provider === 'apple' ? ' Check that Apple shared the email your invite went to.' : ''}
          </Text>
        )}
      </View>

      <View style={styles.footer}>
        <Button
          size="lg"
          block
          onPress={() => router.push('/(auth)/get-started')}
        >
          Get Started
        </Button>
        <Button
          size="lg"
          variant="secondary"
          block
          disabled={busy}
          onPress={() => void handleSwitch()}
        >
          Use a different account
        </Button>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    flex: 1,
    justifyContent: 'space-between',
  },
  hero: {
    flex: 1,
    justifyContent: 'center',
    gap: space[4],
  },
  headline: {
    fontSize: type.size.hero,
    lineHeight: type.size.hero * type.leading.tight,
    letterSpacing: type.tracking.hero,
    fontWeight: type.weight.heavy,
    color: color.ink,
  },
  body: {
    fontSize: type.size.body,
    lineHeight: type.size.body * type.leading.body,
    color: color.slate500,
    maxWidth: 300,
  },
  footer: {
    gap: space[3],
    paddingBottom: space[4],
  },
});
