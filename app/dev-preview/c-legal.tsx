import { useLocalSearchParams, useRouter } from 'expo-router';

import { LegalSetupScreen } from '../../components/creator/v2/legal/LegalSetupScreen';

// Dev only: the one-time legal setup. ?id=1 opens on the ID check, ?done=1 on a creator already verified, ?fail=1 makes the check fail.
export default function Preview() {
  const router = useRouter();
  const { done, id, fail } = useLocalSearchParams<{ done?: string; id?: string; fail?: string }>();
  return (
    <LegalSetupScreen
      identityStatus={done ? 'verified' : id ? 'pending' : 'none'}
      legalName="Ana Diaz"
      onAttest={async () => undefined}
      onVerify={async () => (fail ? { status: 'failed' as const, message: 'The photo was too blurry. Try again.' } : { status: 'verified' as const })}
      onDone={() => router.back()}
      onBack={() => router.back()}
    />
  );
}
