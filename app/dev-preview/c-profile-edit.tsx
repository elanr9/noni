import { useLocalSearchParams } from 'expo-router';

import { ResumeEditor, type Tab } from '../../components/marketplace/ResumeEditor';
import { PREVIEW_RESUME } from './c-profile';

/** ?v=new (nothing filled in), ?v=half, ?tab=you|languages|interests|socials|videos, ?fail=1 (saves fail). */
export default function Preview() {
  const { v, tab, fail } = useLocalSearchParams<{ v?: string; tab?: string; fail?: string }>();
  const resume = v === 'new' ? null : v === 'half' ? { ...PREVIEW_RESUME, languages: [], youtube: null, portfolio: [] } : PREVIEW_RESUME;
  return (
    <ResumeEditor
      resume={resume}
      onBack={() => undefined}
      startTab={tab as Tab | undefined}
      onSave={async () => {
        await new Promise((r) => setTimeout(r, 400));
        if (fail) throw new Error('offline');
      }}
    />
  );
}
