import { useLocalSearchParams } from 'expo-router';

import { AccountsView, type CampaignAccounts } from '../../components/creator/v2/settings/AccountsView';

const OFF = { connected: false, handle: null, followers: null };
const tt = (name: string) => ({ connected: true, handle: name, followers: null, displayName: name, atName: name });

const ONE: CampaignAccounts = { id: 'inkbound', name: 'Inkbound AI', logoPath: null, tiktok: tt('inkbound.elan'), instagram: { ...tt('inkbound.elan'), displayName: 'Elan reads' }, sentBack: false };
const TWO: CampaignAccounts = { id: 'lumen-00', name: 'Lumen Notes', logoPath: null, tiktok: tt('lumen.study'), instagram: OFF, sentBack: false };
const THREE: CampaignAccounts = { id: 'drift-11', name: 'Driftwood', logoPath: null, tiktok: OFF, instagram: OFF, sentBack: true };
const MORE: CampaignAccounts[] = ['Stride Club', 'Pantry Pal', 'Field Notes', 'Mellow'].map((name, i) => ({ id: `more-${i}`, name, logoPath: null, tiktok: tt(`${name.split(' ')[0].toLowerCase()}.daily`), instagram: OFF, sentBack: false }));

/** Dev only: Settings, Accounts. ?v=one (the default), two, three, many (pages), none, loading, fail; ?cheer=1; ?busy=1. */
export default function Preview() {
  const { v = 'one', cheer, busy } = useLocalSearchParams<{ v?: string; cheer?: string; busy?: string }>();
  const campaigns = v === 'loading' || v === 'fail' ? null : v === 'none' ? [] : v === 'two' ? [ONE, TWO] : v === 'three' ? [ONE, TWO, THREE] : v === 'many' ? [ONE, TWO, THREE, ...MORE] : [ONE];
  return (
    <AccountsView
      campaigns={campaigns}
      failed={v === 'fail'}
      cheer={cheer ? { companyId: 'inkbound', platform: 'tiktok' } : null}
      busy={busy ? { companyId: 'lumen-00', platform: 'instagram' } : null}
      onConnect={() => undefined}
      onFix={() => undefined}
      onBack={() => undefined}
    />
  );
}
