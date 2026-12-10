// Creator Settings, in the shape of the manager's: who is signed in, short
// rows grouped in cards with the state on the right, one Notifications switch.
// It is one Settings for every campaign: Accounts, Bank and Contracts each
// open a page that covers all of them. Takes its data as props so the dev preview
// renders it with no session.
import { useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { prefOn, type NotificationCategory, type NotificationPrefs } from '../../../../lib/account-api';
import { PRIVACY_URL, TERMS_URL } from '../../../../lib/admin-settings-api';
import type { BankSetup } from '../../../../lib/payouts-api';
import { color, radius, shadow, space, text } from '../../../../theme/v2';
import { SettingsCard, SettingsRow } from '../../../admin/v2/settings/SettingsParts';
import { BlockedSheet } from '../../../shared/Blocked';
import { Avatar, Button, Chip, Icon, Press, Screen, Sheet, Skeleton, Toggle } from '../../../v2';
import { toast } from '../../../v2/Toast';
import { DeleteSheet, SignOutSheet } from './AccountSheets';

export type SettingsSheet = 'notifications' | 'links' | 'signout' | 'delete' | 'blocked';

/** Where the linked accounts stand over every campaign. */
export type AccountsSummary = {
  /** TikTok and Instagram accounts still to link, over all campaigns. */
  todo: number;
  /** A manager sent a campaign's accounts back. */
  changes: boolean;
};

/** The push categories a creator gets, in the order the sheet lists them. */
export const CREATOR_CATEGORIES: { key: NotificationCategory; label: string }[] = [
  { key: 'reminders', label: 'Reminders' },
  { key: 'earnings', label: 'Earnings' },
  { key: 'briefs', label: 'New briefs' },
  { key: 'reviews', label: 'Post reviews' },
  { key: 'messages', label: 'Messages' },
  { key: 'live', label: 'Posts going live' },
];

export interface CreatorSettingsViewProps {
  name: string | null;
  email: string | null;
  photo: string | null;
  /** In a campaign: there are accounts to link. False before the first one takes them on. */
  hasCampaign: boolean;
  /** null while it loads, or when it could not be read (the row still opens the page). */
  accounts: AccountsSummary | null;
  accountsLoaded?: boolean;
  /** The person's one bank; null while it loads. */
  bank: BankSetup | null;
  /** False while there is too little in the balance to need a bank: the row is left out. */
  bankOffered?: boolean;
  prefs: NotificationPrefs | null;
  /** The phone allows pushes; null before it is known. */
  pushGranted: boolean | null;
  onAllNotifs: (on: boolean) => void;
  onPref: (key: NotificationCategory, on: boolean) => void;
  onAllowPush: () => void;
  canManage: boolean;
  switching?: boolean;
  onSwitchToManager: () => void;
  blockedCount: number;
  onAccounts: () => void;
  onBank: () => void;
  onContracts: () => void;
  onSupport: () => void;
  signOut: () => Promise<void>;
  /** Dev preview: the sheet it opens with. */
  startSheet?: SettingsSheet | null;
}

/** Shimmer block inside a white card. */
const skel = { backgroundColor: color.grey1, marginBottom: 0, boxShadow: 'none' } as const;

/** The state of a row, on its right: amber while something is left to do, grey once done. */
function State({ label, todo }: { label: string | null; todo?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      {label === null ? <Skeleton w={56} h={16} r={8} style={skel} /> : <Text style={[text.meta, { fontSize: 15, fontWeight: todo ? '600' : '400', color: todo ? color.amber : color.grey4 }]}>{label}</Text>}
      <Icon name="chevron_right" size={22} color={color.grey3} />
    </View>
  );
}

export function CreatorSettingsView(p: CreatorSettingsViewProps) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState<SettingsSheet | null>(p.startSheet ?? null);
  const close = () => setOpen(null);

  const accountsLabel = p.accounts === null ? (p.accountsLoaded ? '' : null) : p.accounts.changes ? 'Changes needed' : p.accounts.todo > 0 ? `${p.accounts.todo} to connect` : 'Connected';
  const accountsTodo = p.accounts !== null && (p.accounts.changes || p.accounts.todo > 0);
  const bankLabel = p.bank === null ? null : p.bank === 'done' ? 'Connected' : p.bank === 'in_review' ? 'Finish setup' : 'Connect';

  const on = CREATOR_CATEGORIES.filter((c) => p.prefs !== null && prefOn(p.prefs, c.key)).length;
  const allOn = on === CREATOR_CATEGORIES.length;
  const blockedByPhone = p.pushGranted === false;
  // With every row showing (several companies, manager access, someone blocked) the cards sit closer so the page still fits a phone without scrolling.
  const rows = (p.hasCampaign ? 3 : 2) + 1 + (p.canManage ? 1 : 0) + 2 + (p.blockedCount > 0 ? 1 : 0) + 2;
  const gap = rows >= 10 ? 0 : space[2];

  return (
    <>
      <Screen back title="Settings">
        <ScrollView alwaysBounceVertical={false} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space[4], paddingTop: space[2], paddingBottom: insets.bottom + space[2], gap }}>
          <Animated.View entering={FadeInDown.duration(260)} style={{ marginBottom: space[3] - gap / 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, backgroundColor: color.card, borderRadius: radius.card, ...shadow.card }}>
              <Avatar name={p.name ?? undefined} photo={p.photo} size={44} ring={false} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={[text.row, { fontWeight: '700', color: p.name ? color.ink : color.grey4 }]}>
                  {p.name || 'Add your name'}
                </Text>
                {p.email ? (
                  <Text numberOfLines={1} style={[text.meta, { marginTop: 1 }]}>
                    {p.email}
                  </Text>
                ) : null}
              </View>
            </View>
          </Animated.View>

          <SettingsCard>
            {p.hasCampaign ? <SettingsRow icon="link" label="Accounts" right={<State label={accountsLabel} todo={accountsTodo} />} onPress={p.onAccounts} /> : null}
            {p.bankOffered === false ? null : <SettingsRow icon="account_balance" label="Bank" right={<State label={bankLabel} todo={p.bank !== null && p.bank !== 'done'} />} onPress={p.onBank} />}
            <SettingsRow icon="description" label="Contracts" last onPress={p.onContracts} />
          </SettingsCard>

          <SettingsCard>
            <SettingsRow
              icon="notifications"
              label="Notifications"
              last={!p.canManage}
              value={!blockedByPhone && p.prefs !== null && on > 0 && !allOn ? `${on} of ${CREATOR_CATEGORIES.length}` : undefined}
              right={
                blockedByPhone ? (
                  <Chip small tone="blue" label="Allow" style={{ alignSelf: 'center' }} />
                ) : p.prefs === null || p.pushGranted === null ? (
                  <Skeleton w={48} h={28} r={radius.pill} style={skel} />
                ) : (
                  <Toggle on={on > 0} accessibilityLabel="Notifications" onChange={p.onAllNotifs} />
                )
              }
              onPress={blockedByPhone ? p.onAllowPush : p.prefs === null ? undefined : () => setOpen('notifications')}
            />
            {p.canManage ? (
              <SettingsRow
                icon="swap_horiz"
                label="Switch to campaign manager"
                last
                right={p.switching ? <ActivityIndicator size="small" color={color.grey4} /> : undefined}
                onPress={p.switching ? undefined : p.onSwitchToManager}
              />
            ) : null}
          </SettingsCard>

          <SettingsCard>
            <SettingsRow icon="help" label="Contact support" onPress={p.onSupport} />
            {p.blockedCount > 0 ? <SettingsRow icon="block" label="Blocked" value={String(p.blockedCount)} onPress={() => setOpen('blocked')} /> : null}
            <SettingsRow icon="notes" label="Terms and privacy" last onPress={() => setOpen('links')} />
          </SettingsCard>

          <SettingsCard>
            <SettingsRow icon="arrow_forward" label="Sign out" danger onPress={() => setOpen('signout')} />
            <SettingsRow icon="delete" label="Delete account" danger last onPress={() => setOpen('delete')} />
          </SettingsCard>
        </ScrollView>
      </Screen>

      <Sheet open={open === 'notifications'} onClose={close} title="Notifications" footer={<Button label="Done" onPress={close} />}>
        <View>
          {CREATOR_CATEGORIES.map((c, i) => (
            <View key={c.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderBottomWidth: i === CREATOR_CATEGORIES.length - 1 ? 0 : 1, borderBottomColor: color.grey1 }}>
              <Text style={[text.row, { flex: 1, fontSize: 16 }]}>{c.label}</Text>
              <Toggle on={p.prefs !== null && prefOn(p.prefs, c.key)} accessibilityLabel={c.label} onChange={(v) => p.onPref(c.key, v)} />
            </View>
          ))}
        </View>
      </Sheet>

      <Sheet open={open === 'links'} onClose={close} title="Terms and privacy">
        <View>
          {(
            [
              ['Terms and conditions', TERMS_URL],
              ['Privacy policy', PRIVACY_URL],
            ] as const
          ).map(([label, url], i) => (
            <Press
              key={url}
              accessibilityRole="link"
              accessibilityLabel={label}
              onPress={() => void Linking.openURL(url).catch(() => toast.error('Could not open that page.'))}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderBottomWidth: i === 0 ? 1 : 0, borderBottomColor: color.grey1 }}
            >
              <Text style={[text.row, { flex: 1, fontSize: 16 }]}>{label}</Text>
              <Icon name="open_in_new" size={18} color={color.grey3} />
            </Press>
          ))}
        </View>
      </Sheet>

      <SignOutSheet open={open === 'signout'} onClose={close} signOut={p.signOut} />
      <BlockedSheet open={open === 'blocked'} onClose={close} />
      <DeleteSheet open={open === 'delete'} onClose={close} signOut={p.signOut} />
    </>
  );
}
