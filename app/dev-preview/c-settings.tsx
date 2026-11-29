import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';

import { CreatorSettingsView, type SettingsSheet } from '../../components/creator/v2/settings/SettingsView';
import type { NotificationPrefs } from '../../lib/account-api';
import type { CreatorAccountsView } from '../../lib/creator-settings-api';

const ON = { connected: true, handle: 'fabri.fv', followers: 18400 };
const OFF = { connected: false, handle: null, followers: null };

const DONE: CreatorAccountsView = { tiktok: { handle: '@fabri.fv', state: 'verified' }, instagram: { handle: '@fabri.plays', state: 'verified' }, reason: null, publishing: { tiktok: ON, instagram: ON } };
const HALF: CreatorAccountsView = { tiktok: { handle: '@fabri.lumen', state: 'in_review' }, instagram: { handle: null, state: 'missing' }, reason: null, publishing: { tiktok: ON, instagram: OFF } };

/** ?v=two (two companies, manager access, someone blocked), ?v=new (no company), ?v=loading, ?push=off, ?sheet=accounts|notifications|links|signout|delete. */
export default function Preview() {
  const { v, sheet, push } = useLocalSearchParams<{ v?: string; sheet?: string; push?: string }>();
  const two = v === 'two';
  const fresh = v === 'new';
  const loading = v === 'loading';
  const [prefs, setPrefs] = useState<NotificationPrefs>(two ? { live: false, reminders: false } : {});
  const companies = fresh ? [] : two ? [{ id: 'fieldvision', name: 'FieldVision', logoPath: null }, { id: 'lumen-00', name: 'Lumen', logoPath: null }] : [{ id: 'fieldvision', name: 'FieldVision', logoPath: null }];
  return (
    <CreatorSettingsView
      name={fresh ? 'Maya Chen' : 'Fabrizio Romano'}
      email={fresh ? 'maya@example.com' : 'fabrizio@example.com'}
      photo={null}
      companies={companies}
      accounts={loading ? null : two ? { fieldvision: DONE, 'lumen-00': { ...HALF, publishing: DONE.publishing } } : { fieldvision: v === 'todo' ? HALF : DONE }}
      legalDone={loading ? null : !fresh && v !== 'todo'}
      payouts={loading ? null : v === 'todo' ? 'Not set up' : two ? 'Setting up' : 'Ready'}
      prefs={loading ? null : prefs}
      pushGranted={loading ? null : push !== 'off'}
      onAllNotifs={(on) => setPrefs({ reminders: on, earnings: on, briefs: on, reviews: on, messages: on, live: on })}
      onPref={(key, on) => setPrefs((p) => ({ ...p, [key]: on }))}
      onAllowPush={() => undefined}
      canManage={two}
      onSwitchToManager={() => undefined}
      blockedCount={two ? 1 : 0}
      onProfile={() => undefined}
      onAccounts={() => undefined}
      onLegal={() => undefined}
      onPayouts={() => undefined}
      onSupport={() => undefined}
      signOut={async () => undefined}
      startSheet={(sheet as SettingsSheet | undefined) ?? null}
    />
  );
}
