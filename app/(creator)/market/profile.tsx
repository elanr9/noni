import { useEffect } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { MyProfile } from '../../../components/marketplace/MyProfile';
import { useAuth } from '../../../lib/auth';
import { markProfileConfirmed, profileConfirmed } from '../../../lib/setup';
import type { Tab } from '../../../components/marketplace/ResumeEditor';

const TABS: Tab[] = ['you', 'languages', 'interests', 'socials', 'videos'];

/** The profile editor, pushed from the profile screen, Settings or the Campaigns tab. `tab` opens it on one tab. */
export default function CreatorMarketProfile() {
  const router = useRouter();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const startTab = TABS.find((t) => t === tab);
  const { profile, refreshProfile } = useAuth();
  // Leaving the editor, by the arrow or a swipe, is the creator saying their profile is theirs: what the sign-up chat
  // filled in is not a finished profile until they have been through it.
  const meId = profile?.id;
  const confirmed = profileConfirmed(profile?.onboarding_answers ?? null);
  useEffect(() => {
    if (!meId || confirmed) return;
    return () => {
      void markProfileConfirmed(meId).then(refreshProfile).catch(() => undefined);
    };
  }, [meId, confirmed, refreshProfile]);
  return <MyProfile onBack={() => router.back()} startTab={startTab} />;
}
