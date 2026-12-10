// Creator Settings: who they are, then one Settings for every campaign
// (the accounts linked for each, the bank, the contracts), notifications,
// support, sign out and delete. Opened from the gear on the profile screen.
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useFocusEffect, useRouter, type Href } from 'expo-router';

import { CREATOR_CATEGORIES, CreatorSettingsView, type AccountsSummary } from '../../components/creator/v2/settings/SettingsView';
import { toast } from '../../components/v2/Toast';
import { getNotificationPrefs, setNotificationPref, type NotificationCategory, type NotificationPrefs } from '../../lib/account-api';
import { modesForProfile } from '../../lib/active-mode';
import { getSocialConnectStatusAll } from '../../lib/admin-api';
import { useAuth } from '../../lib/auth';
import { useCompany } from '../../lib/company-context';
import { signedAvatarUrl } from '../../lib/creator-settings-api';
import { useBlocks } from '../../lib/moderation';
import { registerPushToken } from '../../lib/notifications';
import { bankOffered, loadBankSetup, loadPayoutSummaryAll, type BankSetup } from '../../lib/payouts-api';
import { parseSocialAccount } from '../../lib/social-accounts';
import { contactSupport } from '../../lib/support';

export default function CreatorSettingsScreen() {
  const router = useRouter();
  const { profile, session, setActiveMode, signOut } = useAuth();
  const { companies, creatorCompanies, switchToSide } = useCompany();
  const managed = companies.find((c) => c.role !== 'creator');
  const meId = profile?.id ?? null;
  const ids = creatorCompanies.map((c) => c.companyId).join(',');

  const blockedCount = useBlocks((b) => b.blocks.length);
  const [photo, setPhoto] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<AccountsSummary | null>(null);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [bank, setBank] = useState<BankSetup | null>(null);
  // What they could cash out across every campaign; null until it is known.
  const [available, setAvailable] = useState<number | null>(null);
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

  // Coming back from Accounts or Bank shows where each now stands.
  useFocusEffect(
    useCallback(() => {
      if (!meId) return;
      let cancelled = false;
      void loadPushStatus();
      if (ids) {
        const mine = ids.split(',');
        void getSocialConnectStatusAll()
          .then((rows) => {
            if (cancelled) return;
            // A campaign the server has not answered for counts as nothing linked.
            const todo = mine.reduce((n, id) => {
              const social = rows.find((r) => r.company_id === id)?.social_accounts ?? {};
              return n + (['tiktok', 'instagram'] as const).filter((k) => !parseSocialAccount(social[k]).connected).length;
            }, 0);
            setAccounts({ todo, changes: rows.some((r) => mine.includes(r.company_id) && !!r.sent_back) });
          })
          .catch(() => undefined)
          .finally(() => {
            if (!cancelled) setAccountsLoaded(true);
          });
      }
      void loadPayoutSummaryAll(ids ? ids.split(',') : [], meId)
        .then((sum) => {
          if (!cancelled) setAvailable(sum?.wallet.available_cents ?? 0);
        })
        .catch(() => {
          if (!cancelled) setAvailable(0);
        });
      // The bank is the person's, whatever campaigns they are in.
      void loadBankSetup(meId)
        .then((b) => {
          if (!cancelled) setBank(b);
        })
        .catch(() => {
          if (!cancelled) setBank((was) => was ?? 'todo');
        });
      void getNotificationPrefs(meId)
        .then((v) => {
          if (!cancelled) setPrefs(v);
        })
        .catch(() => {
          if (!cancelled) setPrefs({});
        });
      return () => {
        cancelled = true;
      };
    }, [ids, meId, loadPushStatus]),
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
      hasCampaign={creatorCompanies.length > 0}
      accounts={accounts}
      accountsLoaded={accountsLoaded}
      bank={bank}
      // A bank is only offered once it has been started, or there is $10 to send to it.
      bankOffered={bank !== null && available !== null ? bankOffered(bank !== 'todo', available) : bank !== null && bank !== 'todo'}
      prefs={prefs}
      pushGranted={pushGranted}
      onAllNotifs={(on) => void setAllNotifs(on)}
      onPref={(key, on) => void setPref(key, on)}
      onAllowPush={() => void allowPush()}
      canManage={modesForProfile(profile).includes('admin') || managed !== undefined}
      switching={switching}
      onSwitchToManager={() => void switchToManager()}
      blockedCount={blockedCount}
      onAccounts={() => router.push('/(creator)/accounts' as Href)}
      onBank={() => router.push('/(creator)/bank' as Href)}
      onContracts={() => router.push('/(creator)/contracts' as Href)}
      onSupport={() => contactSupport('Noni creator support', profile.full_name)}
      signOut={signOut}
    />
  );
}
