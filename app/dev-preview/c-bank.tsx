import { useLocalSearchParams, useRouter } from 'expo-router';

import { BankSetupScreen } from '../../components/creator/v2/BankSetupScreen';

// Dev only: connecting a bank. ?s=todo (sends the link, the default), sent (link out), done, fail (the bank side is down).
export default function Preview() {
  const router = useRouter();
  const { s = 'todo' } = useLocalSearchParams<{ s?: string }>();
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
