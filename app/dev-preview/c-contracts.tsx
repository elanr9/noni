import { useLocalSearchParams } from 'expo-router';

import { ContractsView } from '../../components/creator/v2/settings/ContractsView';
import type { MyContract } from '../../lib/contracts-api';

const BODY =
  'This Creator Agreement is made on December 5, 2026 between Inkbound AI ("the Company") and Elan Romo ("the Creator") for the campaign "Inkbound AI".\n\n1. The work. The Creator makes short videos and posts for the Company from the briefs in Noni.\n\n2. Pay. The Company pays the Creator for each post that meets the terms shown in Noni.';

const row = (id: string, company: string, signed: string, ended: string | null = null): MyContract => ({
  id,
  company_id: company.toLowerCase().replace(/\s+/g, '-'),
  company_name: company,
  campaign_title: company,
  contract_title: 'Creator Agreement',
  contract_body: BODY,
  signed_name: 'Elan Romo',
  signed_at: signed,
  ended_at: ended,
});

const SOME = [row('a', 'Inkbound AI', '2026-12-05T18:00:00Z'), row('b', 'Lumen Notes', '2026-12-02T18:00:00Z'), row('c', 'Inkbound AI', '2026-11-20T18:00:00Z', '2026-12-05T18:00:00Z')];
const MANY = Array.from({ length: 14 }, (_, i) => row(`m${i}`, ['Inkbound AI', 'Lumen Notes', 'Driftwood', 'Stride Club'][i % 4], `2026-11-${String(28 - i).padStart(2, '0')}T18:00:00Z`, i > 3 ? '2026-12-01T18:00:00Z' : null));

/** Dev only: Settings, Contracts. ?v=some (the default), many (pages), none, loading, fail; ?open=1 opens the first. */
export default function Preview() {
  const { v = 'some', open } = useLocalSearchParams<{ v?: string; open?: string }>();
  const contracts = v === 'loading' || v === 'fail' ? null : v === 'none' ? [] : v === 'many' ? MANY : SOME;
  return <ContractsView contracts={contracts} logos={{}} failed={v === 'fail'} startOpen={open ? 'a' : null} onBack={() => undefined} />;
}
