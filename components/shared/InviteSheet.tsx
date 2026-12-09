import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform, Text, View } from 'react-native';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';

import { useAuth } from '../../lib/auth';
import { useCompany } from '../../lib/company-context';
import { answerInvite, loadPendingInvites, type PendingInvite } from '../../lib/invites-api';
import { onJoinLinkClaimed } from '../../lib/join-link';
import { text } from '../../theme/v2';
import { Button, Sheet } from '../v2';
import { toast } from '../v2/Toast';
import { CompanyMark } from './CompanyMark';

/**
 * A company invited this creator: the sheet shows the company with Accept and
 * Decline. It checks when the app opens, when it comes back to the front and
 * when the invite push arrives, and when a group link invite is claimed. Closing it without answering hides it until
 * the app is opened again.
 */
export function InviteSheet() {
  const { profile, refreshProfile, refreshCompanies } = useAuth();
  const { switchTo } = useCompany();
  const userId = profile?.id ?? null;
  const [invites, setInvites] = useState<PendingInvite[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const check = useCallback(() => {
    if (!userId) return;
    loadPendingInvites()
      .then(setInvites)
      .catch((e: unknown) => console.error('pending invites failed', e));
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    check();
    const front = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setHidden([]);
        check();
      }
    });
    const push =
      Platform.OS === 'web'
        ? null
        : Notifications.addNotificationReceivedListener((n) => {
            if ((n.request.content.data as Record<string, unknown> | null)?.event === 'creator_invite') check();
          });
    // A group link opened while signed in: its invite is this account's now.
    const joined = onJoinLinkClaimed(check);
    return () => {
      front.remove();
      push?.remove();
      joined();
    };
  }, [userId, check]);

  const invite = userId ? (invites.find((i) => !hidden.includes(i.id)) ?? null) : null;
  // The sheet keeps the last company on screen while it slides away.
  const [shownInvite, setShownInvite] = useState<PendingInvite | null>(null);
  if (invite && invite !== shownInvite) setShownInvite(invite);

  const answer = async (accept: boolean) => {
    if (!invite || busy) return;
    setBusy(true);
    try {
      await answerInvite(invite.id, accept);
      setInvites((list) => list.filter((i) => i.id !== invite.id));
      if (!accept) return;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      toast.success(`You joined ${invite.companyName}`);
      const before = profile?.active_company_id ?? null;
      await refreshCompanies();
      if (before && before !== invite.companyId) {
        await switchTo(invite.companyId, 'creator');
      } else {
        await refreshProfile();
        if (!before) router.replace('/(creator)/(tabs)');
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save. Try again.');
      check();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={invite !== null}
      onClose={() => invite && !busy && setHidden((h) => [...h, invite.id])}
      footer={
        <>
          <Button label="Decline" variant="quiet" disabled={busy} onPress={() => void answer(false)} />
          <Button label="Accept" disabled={busy} onPress={() => void answer(true)} />
        </>
      }
    >
      {shownInvite ? (
        <View style={{ alignItems: 'center', gap: 16, paddingTop: 8, paddingBottom: 8 }}>
          <CompanyMark companyId={shownInvite.companyId} name={shownInvite.companyName} logoPath={shownInvite.logoPath} size={72} />
          <Text style={[text.card, { fontSize: 24, lineHeight: 30, textAlign: 'center' }]}>Join {shownInvite.companyName}</Text>
        </View>
      ) : null}
    </Sheet>
  );
}
