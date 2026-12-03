// Creator Settings: who they are, what each campaign still needs from them
// (accounts, payouts), notifications, support, sign out and
// delete. Opened from the gear on the profile screen.
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useFocusEffect, useRouter } from 'expo-router';

import { CREATOR_CATEGORIES, CreatorSettingsView } from '../../components/creator/v2/settings/SettingsView';
import { toast } from '../../components/v2/Toast';
import { getNotificationPrefs, setNotificationPref, type NotificationCategory, type NotificationPrefs } from '../../lib/account-api';
import { modesForProfile } from '../../lib/active-mode';
import { useAuth } from '../../lib/auth';
import { useCompany } from '../../lib/company-context';
import { accountsStatus, loadCreatorAccountsAll, signedAvatarUrl, type CreatorAccountsView } from '../../lib/creator-settings-api';
import { useBlocks } from '../../lib/moderation';
import { registerPushToken } from '../../lib/notifications';
import { loadPayoutSummaryAll, payoutSetupLabel } from '../../lib/payouts-api';
import { contactSupport } from '../../lib/support';

export default function CreatorSettingsScreen() {
  const router = useRouter();
  const { profile, session, setActiveMode, signOut } = useAuth();
  const { companies, creatorCompanies, enterCompany, switchToSide } = useCompany();
  const managed = companies.find((c) => c.role !== 'creator');
  const meId = profile?.id ?? null;
  const ids = creatorCompanies.map((c) => c.companyId).join(',');

  const blockedCount = useBlocks((b) => b.blocks.length);
  const [photo, setPhoto] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Record<string, CreatorAccountsView> | null>(null);
  const [accountsFailed, setAccountsFailed] = useState(false);
  const [payouts, setPayouts] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [pushGranted, setPushGranted] = useState<boolean | null>(null);
  const [switching, setSwitching] = useState(false);

  const avatarPath = profile?.avatar_path ?? null;
  useEffect(() => {
    let cancelled = false;
    void signedAvatarUrl(avatarPath).then((url) => {
      if (!cancelled) setPhoto(url);
    });
    return () => {
      cancelled = true;
    };
  }, [avatarPath]);

  const loadAccounts = useCallback(async () => {
    if (!meId || !ids) return;
    setAccountsFailed(false);
    try {
      setAccounts(await loadCreatorAccountsAll(ids.split(','), meId));
    } catch {
      setAccountsFailed(true);
    }
  }, [ids, meId]);

  const loadPushStatus = useCallback(async () => {
    if (Platform.OS === 'web') {
      setPushGranted(false);
      return;
    }
    try {
      const { status } = await Notifications.getPermissionsAsync();
      setPushGranted(status === 'granted');
    } catch {
      setPushGranted(false);
    }
  }, []);

  // Coming back from account setup or payouts shows where each now stands.
  useFocusEffect(
    useCallback(() => {
      if (!meId) return;
      let cancelled = false;
      void loadAccounts();
      void loadPushStatus();
      void getNotificationPrefs(meId)
        .then((v) => {
          if (!cancelled) setPrefs(v);
        })
        .catch(() => {
          if (!cancelled) setPrefs({});
        });
      if (ids) {
        void loadPayoutSummaryAll(ids.split(','), meId)
          .then((s) => {
            if (!cancelled && s) setPayouts(payoutSetupLabel(s.wallet));
          })
          .catch(() => undefined);
      }
      return () => {
        cancelled = true;
      };
    }, [ids, meId, loadAccounts, loadPushStatus]),
  );

  // Coming back from the phone's Settings app picks up a permission change.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void loadPushStatus();
    });
    return () => sub.remove();
  }, [loadPushStatus]);

  const allowPush = async () => {
    if (Platform.OS === 'web') return;
    try {
      const current = await Notifications.getPermissionsAsync();
      if (current.status === 'granted') {
        setPushGranted(true);
        return;
      }
      if (current.canAskAgain) {
        const { status } = await Notifications.requestPermissionsAsync();
        setPushGranted(status === 'granted');
        if (status === 'granted' && meId) void registerPushToken(meId);
        return;
      }
      await Linking.openSettings();
    } catch {
      toast.error('Could not update notifications. Try again.');
    }
  };

  const setPref = async (key: NotificationCategory, on: boolean) => {
    const before = prefs ?? {};
    setPrefs({ ...before, [key]: on });
    try {
      setPrefs(await setNotificationPref(key, on));
    } catch {
      setPrefs(before);
      toast.error('Could not save that setting. Try again.', { label: 'Retry', onPress: () => void setPref(key, on) });
    }
  };

  const setAllNotifs = async (on: boolean) => {
    const before = prefs ?? {};
    setPrefs({ ...before, ...Object.fromEntries(CREATOR_CATEGORIES.map((c) => [c.key, on])) });
    try {
      // One at a time: each call answers with the whole saved set, and the last one wins.
      let saved = before;
      for (const c of CREATOR_CATEGORIES) saved = await setNotificationPref(c.key, on);
      setPrefs(saved);
    } catch {
      setPrefs(before);
      toast.error('Could not save that setting. Try again.', { label: 'Retry', onPress: () => void setAllNotifs(on) });
    }
  };

  const switchToManager = async () => {
    setSwitching(true);
    try {
      // The app may be on a company they only create for: the manager side opens on one they manage.
      if (modesForProfile(profile!).includes('admin')) await setActiveMode('admin');
      else if (managed) await switchToSide(managed.companyId, 'admin');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not switch. Try again.');
    } finally {
      setSwitching(false);
    }
  };

  if (!profile) return null;

  return (
    <CreatorSettingsView
      name={profile.full_name?.trim() || null}
      email={session?.user.email ?? null}
      photo={photo}
      companies={creatorCompanies.map((c) => ({ id: c.companyId, name: c.name, logoPath: c.logoPath }))}
      accounts={accounts}
      accountsFailed={accountsFailed}
      onRetryAccounts={() => void loadAccounts()}
      payouts={payouts}
      prefs={prefs}
      pushGranted={pushGranted}
      onAllNotifs={(on) => void setAllNotifs(on)}
      onPref={(key, on) => void setPref(key, on)}
      onAllowPush={() => void allowPush()}
      canManage={modesForProfile(profile).includes('admin') || managed !== undefined}
      switching={switching}
      onSwitchToManager={() => void switchToManager()}
      blockedCount={blockedCount}
      onAccounts={async (companyId, next) => {
        try {
          await enterCompany(companyId);
          // A manager sent the accounts back: fix them where they were sent. Otherwise the connect screen, to link, reconnect or change an account.
          const sentBack = accounts?.[companyId] ? accountsStatus(accounts[companyId]).changes : false;
          router.push(sentBack ? '/(creator)/setup/submit' : '/(creator)/setup/connect');
        } catch {
          toast.error('Could not open that campaign. Try again.');
        }
      }}
      // Not set up: straight to connecting a bank, which starts Mercury onboarding. Otherwise the payouts screen.
      onPayouts={() => router.push(payouts === 'Not set up' ? '/(creator)/bank' : '/(creator)/payouts')}
      onSupport={() => contactSupport('Noni creator support', profile.full_name)}
      signOut={signOut}
    />
  );
}
