import { useState } from 'react';
import { router } from 'expo-router';

import { useAuth } from '../../lib/auth';
import { registerPushToken } from '../../lib/notifications';
import { OnboardingShell, QuietButton, StepCard } from './_shell';

/** Step 2, the last: push, so a new brief or a review never waits on the creator opening the app. Everything else (accounts, warm up, agreement) is on the setup list. */
export default function NotificationsScreen() {
  const { session } = useAuth();
  const [busy, setBusy] = useState(false);
  const next = () => router.push('/(onboarding)/done');

  const allow = async () => {
    setBusy(true);
    // Never throws; a denied prompt just means no pushes until Settings.
    if (session) await registerPushToken(session.user.id);
    setBusy(false);
    next();
  };

  return (
    <OnboardingShell
      step={2}
      onBack={() => router.back()}
      title="Turn on notifications"
      primaryLabel="Allow notifications"
      primaryBusy={busy}
      onPrimary={() => void allow()}
      footerExtra={<QuietButton label="Not now" disabled={busy} onPress={next} />}
    >
      <StepCard icon="inbox" label="New briefs" />
      <StepCard icon="mark_chat_unread" label="Reviews and messages" />
      <StepCard icon="payments" label="Getting paid" />
    </OnboardingShell>
  );
}
