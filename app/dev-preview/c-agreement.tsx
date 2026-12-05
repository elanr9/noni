import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';

import { AgreementLock, AgreementUpdateCard, AgreementUpdateScreen } from '../../components/creator/v2/agreement/AgreementUpdateScreen';
import { ListingEditor, type EditorPart } from '../../components/marketplace/ListingEditor';
import { Screen } from '../../components/v2';
import type { AgreementUpdate, TermLine, TermsPreview, TermsStatus } from '../../lib/agreement-updates';
import type { Listing } from '../../lib/marketplace';
import { PREVIEW_LISTING } from '../../lib/marketplace-preview';

const TODAY = '2026-12-05';
const CUT: TermLine[] = [
  { key: 'video', label: 'A video', from: '$15', to: '$10', worse: true },
  { key: 'views', label: 'Per 1,000 views', from: '$1', to: '$2', worse: false },
];
const MANY: TermLine[] = [
  { key: 'video', label: 'A video', from: '$10', to: '$0', worse: true },
  { key: 'slideshow', label: 'A slideshow', from: '$5', to: '$0', worse: true },
  { key: 'views', label: 'Per 1,000 views', from: '$1', to: '$3', worse: false },
  { key: 'cap', label: 'Most view pay a post', from: '$300', to: '$500', worse: false },
  { key: 'min_views', label: 'Views to get paid', from: '1,000', to: '2,000', worse: true },
  { key: 'posts', label: 'Posts a day', from: '2 to 3', to: '3 to 4', worse: true },
  { key: 'days', label: 'Post days', from: 'Monday to Friday', to: 'Every day', worse: true },
];
const UPDATE: AgreementUpdate = {
  id: 'u1',
  company_id: 'inkbound',
  company_name: 'Inkbound AI',
  logo_path: null,
  brand_color: '#1BA6EE',
  listing_id: 'l1',
  status: 'pending',
  contract_title: 'Creator agreement',
  contract_body: 'This Creator Agreement is made on December 5, 2026 between Inkbound AI ("the Company") and Elan Romo ("the Creator") for the campaign "Inkbound AI". It replaces the agreement between them signed on December 2, 2026. It starts on December 13, 2026, or on the day the Creator signs if that is later.\n\n1. The work. The Creator makes short videos and posts for the Company from the briefs in Noni.',
  lines: CUT,
  worse: true,
  starts_on: '2026-12-13',
  sign_by: '2026-12-13',
  legal_name: 'Elan Romo',
};
const PREVIEW: TermsPreview = { lines: CUT, worse: true, creators: 4, today: TODAY, min_start: '2026-12-12', max_start: '2027-03-05', starts_on: '2026-12-12', sign_by: '2026-12-12' };
const STATUS: TermsStatus = {
  change: { id: 'c1', lines: CUT, worse: true, via: 'company', starts_on: '2026-12-13', sign_by: '2026-12-13', created_at: '2026-12-05T10:00:00Z' },
  creators: [
    { update_id: 'a', creator_id: 'a', name: 'Maya Lopez', avatar_path: null, status: 'pending', signed_at: null, sign_by: '2026-12-13' },
    { update_id: 'b', creator_id: 'b', name: 'Jordan Reyes', avatar_path: null, status: 'overdue', signed_at: null, sign_by: '2026-12-13' },
    { update_id: 'c', creator_id: 'c', name: 'Sam Carter', avatar_path: null, status: 'signed', signed_at: '2026-12-06T10:00:00Z', sign_by: '2026-12-13' },
    { update_id: 'd', creator_id: 'd', name: 'Priya Shah', avatar_path: null, status: 'signed', signed_at: '2026-12-06T10:00:00Z', sign_by: '2026-12-13' },
  ],
  request: null,
};

// Dev only: a change of pay, both sides.
// ?v=update | many | raise | overdue | done | lock | card | editor (&part=review|signing|ask|pay, &noni=1)
export default function Preview() {
  const { v = 'update', part, noni } = useLocalSearchParams<{ v?: string; part?: string; noni?: string }>();
  const none = () => undefined;
  const sign = async () => ({ pay_from: '2026-12-13' });
  const leave = async () => undefined;

  if (v === 'lock') return <AgreementLock update={{ ...UPDATE, status: 'overdue' }} onSign={none} />;
  if (v === 'card') {
    return (
      <Screen title="Home">
        <View style={{ paddingHorizontal: 20 }}>
          <AgreementUpdateCard update={UPDATE} onPress={none} today={TODAY} />
          <AgreementUpdateCard update={{ ...UPDATE, id: 'u2', starts_on: TODAY, sign_by: '2026-12-12', lines: [{ key: 'posts', label: 'Posts a day', from: '2 to 3', to: '1 to 3', worse: false }] }} onPress={none} today={TODAY} />
        </View>
      </Screen>
    );
  }
  if (v === 'editor') {
    return (
      <ListingEditor
        listing={noni ? ({ ...PREVIEW_LISTING, terms_by_noni: true, video_post_cents: 0, static_post_cents: 0, cents_per_1k_views: 300, view_pay_cap_cents: 50000 } as Listing) : PREVIEW_LISTING}
        companyName="Inkbound AI"
        startPart={part as EditorPart | undefined}
        startPreview={part === 'review' ? PREVIEW : undefined}
        status={STATUS}
        onPreview={async () => PREVIEW}
        onRemind={async () => 2}
        onAsk={async () => undefined}
        onBack={none}
        onSave={async () => undefined}
      />
    );
  }
  const update: AgreementUpdate =
    v === 'many'
      ? { ...UPDATE, lines: MANY }
      : v === 'raise'
        ? { ...UPDATE, lines: [{ key: 'video', label: 'A video', from: '$10', to: '$15', worse: false }], worse: false, starts_on: TODAY, sign_by: '2026-12-12' }
        : v === 'overdue'
          ? { ...UPDATE, status: 'overdue' }
          : UPDATE;
  return <AgreementUpdateScreen update={update} defaultName="Elan Romo" onSign={sign} onLeave={leave} onBack={none} onDone={none} initialDone={v === 'done' ? '2026-12-13' : undefined} today={TODAY} />;
}
