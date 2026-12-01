// Book the call with the Noni team. The calendar is the team's Calendly, shown
// by the website in a browser sheet; the page sends the app back the moment a
// time is booked, so nobody has to say they did it.
import { useState } from 'react';
import * as WebBrowser from 'expo-web-browser';
import { useRouter } from 'expo-router';

import { CallView, type CallState } from '../../../components/creator/v2/campaign/CallView';
import { tap } from '../../../components/v2';
import { toast } from '../../../components/v2/Toast';
import { useAuth } from '../../../lib/auth';
import { markCallBooked, refreshSetupState } from '../../../lib/setup';

const BOOKING_URL = 'https://www.usenoni.app/call';
const RETURN_URL = 'noni://call-booked';

export default function CallScreen() {
  const router = useRouter();
  const { profile, session, refreshProfile } = useAuth();
  const [state, setState] = useState<CallState>('todo');
  const [busy, setBusy] = useState(false);

  const booked = async () => {
    if (!profile) return;
    setState('booked');
    tap();
    try {
      await markCallBooked(profile.id);
      await refreshProfile();
      if (profile.active_company_id) await refreshSetupState(profile.active_company_id, profile.id);
    } catch {
      toast.error('Could not save that. Try again.', { label: 'Retry', onPress: () => void booked() });
    }
  };

  const pick = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const q = new URLSearchParams({ name: profile?.full_name?.trim() ?? '', email: session?.user.email ?? '' });
      // An ephemeral session opens with no "wants to sign in" prompt.
      const result = await WebBrowser.openAuthSessionAsync(`${BOOKING_URL}?${q.toString()}`, RETURN_URL, { preferEphemeralSession: true });
      if (result.type === 'success') await booked();
      else setState('tried');
    } catch {
      toast.error('Could not open the calendar. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return <CallView state={state} busy={busy} onPick={() => void pick()} onAlready={() => void booked()} onDone={() => router.back()} />;
}
