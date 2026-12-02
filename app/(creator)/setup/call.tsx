// Book the call with the Noni team: the team's Calendly sits right on the
// screen, and booking a time marks the call done, so nobody has to say they did it.
import { useMemo, useState } from 'react';
import { useRouter } from 'expo-router';

import { CallView, calendlyUrl, type CallState } from '../../../components/creator/v2/campaign/CallView';
import { tap } from '../../../components/v2';
import { toast } from '../../../components/v2/Toast';
import { useAuth } from '../../../lib/auth';
import { markCallBooked, refreshSetupState } from '../../../lib/setup';

export default function CallScreen() {
  const router = useRouter();
  const { profile, session, refreshProfile } = useAuth();
  const [state, setState] = useState<CallState>('todo');
  const url = useMemo(() => calendlyUrl({ name: profile?.full_name?.trim(), email: session?.user.email }), [profile?.full_name, session?.user.email]);

  const booked = async () => {
    if (!profile || state === 'booked') return;
    setState('booked');
    tap();
    try {
      await markCallBooked(profile.id);
      await refreshProfile();
      if (profile.active_company_id) await refreshSetupState(profile.active_company_id, profile.id);
    } catch {
      toast.error('Could not save that. Try again.', { label: 'Retry', onPress: () => void markCallBooked(profile.id) });
    }
  };

  return <CallView state={state} url={url} onBooked={() => void booked()} onDone={() => router.back()} />;
}
