import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { BankSetupScreen } from '../../components/creator/v2/BankSetupScreen';
import { LegalSetupScreen } from '../../components/creator/v2/legal/LegalSetupScreen';
import { BankConnected } from '../../components/creator/v2/settings/BankConnected';

// Dev only: the bank. ?id=1 puts the ID check first, as Connect bank does for someone not verified yet (&id=failed opens on a failed check). ?s=todo (sends the link, the default), sent (link out), done, fail (the bank side is down), connected (Settings with a bank; &confirm=1 opens Change bank).
export default function Preview() {
  const router = useRouter();
  const { s = 'todo', confirm, id } = useLocalSearchParams<{ s?: string; confirm?: string; id?: string }>();
  const [verified, setVerified] = useState(false);
  if (s === 'connected') return <BankConnected onDone={() => router.back()} onChange={async () => new Promise((r) => setTimeout(r, 900))} startConfirm={!!confirm} />;
  if (id && !verified) {
    return (
      <LegalSetupScreen
        identityStatus={id === 'failed' ? 'failed' : 'none'}
        onAttest={async () => undefined}
        onVerify={async () => {
          await new Promise((r) => setTimeout(r, 900));
          return id === 'failed' ? { status: 'failed', message: 'The SSN did not match the name and birth date on your ID. Check the number and try again.' } : { status: 'verified' };
        }}
        onDone={() => setVerified(true)}
        onBack={() => router.back()}
        at={1}
        total={2}
        doneLabel="Connect bank"
      />
    );
  }
  return (
    <BankSetupScreen
      at={id ? 2 : undefined}
      total={id ? 2 : undefined}
      initial={s === 'sent' ? 'in_review' : s === 'done' ? 'done' : 'todo'}
      email="fabrizio@example.com"
      onStart={async () => {
        await new Promise((r) => setTimeout(r, 900));
        if (s === 'fail') throw new Error('Bank setup is down. Try again soon.');
        return { alreadySetUp: false };
      }}
      onCheck={async () => ({ ready: false, message: 'Not finished yet.' })}
      onLegal={() => undefined}
      onDone={() => router.back()}
      onBack={() => router.back()}
    />
  );
}
