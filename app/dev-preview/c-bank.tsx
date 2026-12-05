import { useLocalSearchParams, useRouter } from 'expo-router';

import { BankSetupScreen } from '../../components/creator/v2/BankSetupScreen';
import { BankConnected } from '../../components/creator/v2/settings/BankConnected';

// Dev only: the bank. ?s=todo (sends the link, the default), sent (link out), done, fail (the bank side is down), connected (Settings with a bank; &confirm=1 opens Change bank).
export default function Preview() {
  const router = useRouter();
  const { s = 'todo', confirm } = useLocalSearchParams<{ s?: string; confirm?: string }>();
  if (s === 'connected') return <BankConnected onDone={() => router.back()} onChange={async () => new Promise((r) => setTimeout(r, 900))} startConfirm={!!confirm} />;
  return (
    <BankSetupScreen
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
