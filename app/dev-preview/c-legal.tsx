import { useLocalSearchParams, useRouter } from 'expo-router';

import { LegalSetupScreen } from '../../components/creator/v2/legal/LegalSetupScreen';
import { EMPTY_LEGAL, type LegalDetails } from '../../lib/legal';

// Dev only: the one-time legal setup. ?done=1 opens the review page of a creator who finished.
const FILLED: LegalDetails = { firstName: 'Ana', lastName: 'Diaz', dateOfBirth: '2000-01-15', country: 'US', line1: '1100 Congress Avenue', line2: 'Apt 1', city: 'Austin', region: 'TX', postalCode: '78701' };

export default function Preview() {
  const router = useRouter();
  const { done, id } = useLocalSearchParams<{ done?: string; id?: string }>();
  return (
    <LegalSetupScreen
      initial={done || id ? FILLED : EMPTY_LEGAL}
      completed={!!done || !!id}
      identityStatus={done ? 'verified' : 'none'}
      identityRequired={!!id}
      onSave={async () => undefined}
      onVerify={async () => ({ status: 'verified' as const })}
      onProbe={async () => true}
      onDone={() => router.back()}
      onBack={() => router.back()}
    />
  );
}
