import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { DoneScreen } from '../../../components/creator/v2/campaign/DoneScreen';
import { MyProfile } from '../../../components/marketplace/MyProfile';
import { useAuth } from '../../../lib/auth';
import { useCompany } from '../../../lib/company-context';
import { callBooked, finishStepLocally, markProfileConfirmed, profileConfirmed, refreshSetupState } from '../../../lib/setup';
import { useStarter } from '../../../lib/starter';
import type { Tab } from '../../../components/marketplace/ResumeEditor';

const TABS: Tab[] = ['you', 'languages', 'interests', 'socials', 'videos'];
/** The longest the done screen holds its button back for the save. */
const SAVE_WAIT_MS = 4000;

/** The profile editor, pushed from the profile screen, Settings or the Campaigns tab. `tab` opens it on one tab. */
export default function CreatorMarketProfile() {
  const router = useRouter();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const startTab = TABS.find((t) => t === tab);
  const { profile, refreshProfile } = useAuth();
  const { noCampaign } = useCompany();
  const meId = profile?.id;
  const companyId = profile?.active_company_id ?? null;
  const confirmed = profileConfirmed(profile?.onboarding_answers ?? null);
  const booked = callBooked(profile?.onboarding_answers ?? null);

  // Being through the editor is the creator saying their profile is theirs: what the sign-up chat filled in is not a
  // finished profile until then. The setup list is read again once that is saved, so the step is ticked the first
  // time they come back to it.
  const saving = useRef<Promise<void> | null>(null);
  const confirm = useCallback((): Promise<void> => {
    if (!meId) return Promise.resolve();
    saving.current ??= markProfileConfirmed(meId)
      .then(() =>
        Promise.all([
          refreshProfile(),
          noCampaign ? useStarter.getState().load(meId, true, booked) : companyId ? refreshSetupState(companyId, meId) : null,
        ]),
      )
      .then(
        () => undefined,
        () => {
          // Not saved: leaving the screen tries once more.
          saving.current = null;
        },
      );
    return saving.current;
  }, [meId, companyId, noCampaign, booked, refreshProfile]);

  // Left by the arrow or a swipe: it still counts.
  const onLeave = useRef<() => void>(() => undefined);
  useEffect(() => {
    onLeave.current = () => {
      if (!confirmed) void confirm();
    };
  }, [confirmed, confirm]);
  useEffect(() => () => onLeave.current(), []);

  // Done on the last question, the first time through: the step is ticked now and the burst plays.
  const [party, setParty] = useState(false);
  const finish = () => {
    if (companyId && meId && !noCampaign) {
      const { settle } = finishStepLocally(companyId, meId, { profile: 'done' });
      void confirm().finally(settle);
    } else void confirm();
    setParty(true);
  };
  const closing = useRef(false);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    const wait = new Promise<void>((resolve) => setTimeout(resolve, SAVE_WAIT_MS));
    void Promise.race([saving.current ?? Promise.resolve(), wait]).then(() => router.back());
  };

  if (party) return <DoneScreen title="Profile complete!" onDone={close} />;
  return <MyProfile onBack={() => router.back()} onFinish={confirmed || startTab ? undefined : finish} startTab={startTab} />;
}
