import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';

import { CreatorSettingsView, type SettingsSheet } from '../../components/creator/v2/settings/SettingsView';
import type { NotificationPrefs } from '../../lib/account-api';
/** ?v=two (manager access, someone blocked), ?v=todo (things left to do), ?v=new (no company), ?v=loading, ?push=off, ?sheet=notifications|links|signout|delete. */
export default function Preview() {
  const { v, sheet, push } = useLocalSearchParams<{ v?: string; sheet?: string; push?: string }>();
  const two = v === 'two';
  const fresh = v === 'new';
  const loading = v === 'loading';
  const [prefs, setPrefs] = useState<NotificationPrefs>(two ? { live: false, reminders: false } : {});
  return (
    <CreatorSettingsView
      name={fresh ? 'Maya Chen' : 'Fabrizio Romano'}
      email={fresh ? 'maya@example.com' : 'fabrizio@example.com'}
      photo={null}
      hasCampaign={!fresh}
      accounts={loading ? null : v === 'todo' ? { todo: 1, changes: false } : { todo: 0, changes: false }}
      accountsLoaded={!loading}
      bank={loading ? null : v === 'todo' ? 'todo' : two ? 'in_review' : 'done'}
      prefs={loading ? null : prefs}
      pushGranted={loading ? null : push !== 'off'}
      onAllNotifs={(on) => setPrefs({ reminders: on, earnings: on, briefs: on, reviews: on, messages: on, live: on })}
      onPref={(key, on) => setPrefs((p) => ({ ...p, [key]: on }))}
      onAllowPush={() => undefined}
      canManage={two}
      onSwitchToManager={() => undefined}
      blockedCount={two ? 1 : 0}
      onAccounts={() => undefined}
      onBank={() => undefined}
      onContracts={() => undefined}
      onSupport={() => undefined}
      signOut={async () => undefined}
      startSheet={(sheet as SettingsSheet | undefined) ?? null}
    />
  );
}
