import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';

import { HomeHeader } from '../../components/creator/v2/HomeHeader';
import { SetupChecklist, companyStep, personSteps, starterSteps, type SetupStep } from '../../components/creator/v2/setup/SetupChecklist';
import { Screen } from '../../components/v2';
import { deriveSetupState } from '../../lib/setup';

// Dev only: the creator setup list. ?done=N finishes the first N steps, ?review=1 puts warm up in review,
// ?starter=1 is a creator no campaign has taken on, ?manager=1 is someone who manages the company and posts for it.
// Tapping the open step finishes it, to see the burst.
export default function Preview() {
  const { done, review, starter, manager } = useLocalSearchParams<{ done?: string; review?: string; starter?: string; manager?: string }>();
  const [n, setN] = useState(Number(done ?? 0));
  const state = deriveSetupState(null, null, { full: !manager, profileReady: false, legalReady: false, agreement: 'to_sign', invited: false, applicationId: null, listingId: null });
  const base: SetupStep[] = starter ? starterSteps({ profileReady: false, call: false, campaign: review ? 'applied' : 'none' }) : [...personSteps(state), ...(manager ? [] : [companyStep('Inkbound AI')])];
  const steps = base.map((s, i) => ({ ...s, done: i < n, waiting: !!review && i === base.length - 1 && i >= n }));
  return (
    <Screen>
      <SetupChecklist
        header={<HomeHeader name="Fabrizio" photo="https://i.pravatar.cc/120?img=12" unread={2} chips={false} onProfile={() => undefined} onBell={() => undefined} />}
        steps={steps}
        onStep={() => setN((v) => Math.min(base.length, v + 1))}
      />
    </Screen>
  );
}
