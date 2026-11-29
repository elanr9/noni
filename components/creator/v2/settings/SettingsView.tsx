// Creator Settings, in the shape of the manager's: an identity card, short
// rows grouped in cards with the state on the right, one Notifications switch,
// everything deeper in a sheet. Takes its data as props so the dev preview
// renders it with no session.
import { useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { prefOn, type NotificationCategory, type NotificationPrefs } from '../../../../lib/account-api';
import { PRIVACY_URL, TERMS_URL } from '../../../../lib/admin-settings-api';
import { accountsStatus, accountsStatusAll, type AccountsStatus, type CreatorAccountsView } from '../../../../lib/creator-settings-api';
import { color, radius, shadow, space, text } from '../../../../theme/v2';
import { SettingsCard, SettingsRow } from '../../../admin/v2/settings/SettingsParts';
import { BlockedSheet } from '../../../shared/Blocked';
import { CompanyMark } from '../../../shared/CompanyMark';
import { Avatar, Button, Chip, Icon, Press, Screen, Sheet, Skeleton, Toggle } from '../../../v2';
import { toast } from '../../../v2/Toast';
import { DeleteSheet, SignOutSheet } from './AccountSheets';

export type SettingsSheet = 'accounts' | 'notifications' | 'links' | 'signout' | 'delete' | 'blocked';

/** The push categories a creator gets, in the order the sheet lists them. */
export const CREATOR_CATEGORIES: { key: NotificationCategory; label: string }[] = [
  { key: 'reminders', label: 'Reminders' },
  { key: 'earnings', label: 'Earnings' },
  { key: 'briefs', label: 'New briefs' },
  { key: 'reviews', label: 'Post reviews' },
  { key: 'messages', label: 'Messages' },
  { key: 'live', label: 'Posts going live' },
];

export type SettingsCompany = { id: string; name: string; logoPath: string | null };

export interface CreatorSettingsViewProps {
  name: string | null;
  email: string | null;
  photo: string | null;
  /** Every company the creator is in. Empty before the first one takes them on. */
  companies: SettingsCompany[];
  /** Account setup by company id; null while it loads. */
  accounts: Record<string, CreatorAccountsView> | null;
  accountsFailed?: boolean;
  /** null while it loads. */
  legalDone: boolean | null;
  /** "Ready", "Setting up" or "Not set up"; null while it loads. */
  payouts: string | null;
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
  onProfile: () => void;
  /** Opens one company's account setup at the step that is next. */
  onAccounts: (companyId: string, next: AccountsStatus['next']) => void;
  onRetryAccounts?: () => void;
  onLegal: () => void;
  onPayouts: () => void;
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

  const views = p.accounts ? p.companies.map((c) => p.accounts?.[c.id]).filter((v): v is CreatorAccountsView => !!v) : [];
  const all = accountsStatusAll(views);
  const openAccounts = () => {
    if (p.accountsFailed) return p.onRetryAccounts?.();
    if (p.companies.length > 1) return setOpen('accounts');
    const only = p.companies[0];
    if (only) p.onAccounts(only.id, all?.next ?? 'handles');
  };

  const on = CREATOR_CATEGORIES.filter((c) => p.prefs !== null && prefOn(p.prefs, c.key)).length;
  const allOn = on === CREATOR_CATEGORIES.length;
  const blockedByPhone = p.pushGranted === false;
  // With every row showing (several companies, manager access, someone blocked) the cards sit closer so the page still fits a phone without scrolling.
  const rows = (p.companies.length > 0 ? 3 : 1) + 1 + (p.canManage ? 1 : 0) + 2 + (p.blockedCount > 0 ? 1 : 0) + 2;
  const gap = rows >= 10 ? 0 : space[2];

  return (
    <>
      <Screen back title="Settings">
        <ScrollView alwaysBounceVertical={false} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space[4], paddingTop: space[2], paddingBottom: insets.bottom + space[2], gap }}>
          <Animated.View entering={FadeInDown.duration(260)} style={{ marginBottom: space[3] - gap / 2 }}>
            <Press
              accessibilityRole="button"
              accessibilityLabel="Edit profile"
              onPress={p.onProfile}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, backgroundColor: color.card, borderRadius: radius.card, ...shadow.card }}
            >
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
              <Icon name="chevron_right" size={22} color={color.grey3} />
            </Press>
          </Animated.View>

          <SettingsCard>
            {p.companies.length > 0 ? (
              <SettingsRow
                icon="link"
                label="Accounts"
                right={<State label={p.accountsFailed ? 'Retry' : all ? all.label : null} todo={p.accountsFailed || (all ? all.tone === 'amber' : false)} />}
                onPress={openAccounts}
              />
            ) : null}
            <SettingsRow
              icon="badge"
              label="Legal details"
              last={p.companies.length === 0}
              right={<State label={p.legalDone === null ? null : p.legalDone ? 'Done' : 'To do'} todo={p.legalDone === false} />}
              onPress={p.onLegal}
            />
            {p.companies.length > 0 ? <SettingsRow icon="payments" label="Payouts" last right={<State label={p.payouts} todo={p.payouts !== null && p.payouts !== 'Ready'} />} onPress={p.onPayouts} /> : null}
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

      <Sheet open={open === 'accounts'} onClose={close} title="Accounts">
        <View>
          {p.companies.map((c, i) => {
            const v = p.accounts?.[c.id];
            const s = v ? accountsStatus(v) : null;
            return (
              <Press
                key={c.id}
                accessibilityRole="button"
                accessibilityLabel={`${c.name}, ${s?.label ?? ''}`}
                onPress={() => {
                  close();
                  p.onAccounts(c.id, s?.next ?? 'handles');
                }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, borderBottomWidth: i === p.companies.length - 1 ? 0 : 1, borderBottomColor: color.grey1 }}
              >
                <CompanyMark companyId={c.id} name={c.name} logoPath={c.logoPath} size={36} />
                <Text numberOfLines={1} style={[text.row, { flex: 1, fontSize: 16 }]}>
                  {c.name}
                </Text>
                {s ? <Chip small tone={s.tone} label={s.label} style={{ alignSelf: 'center' }} /> : null}
                <Icon name="chevron_right" size={22} color={color.grey3} />
              </Press>
            );
          })}
        </View>
      </Sheet>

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
