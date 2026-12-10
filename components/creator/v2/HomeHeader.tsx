// The top of every creator tab: the profile button, the campaign bar and the
// bell. It sits above the scrolling content, in the same place on each tab.
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { useAuth } from '../../../lib/auth';
import { useCompany } from '../../../lib/company-context';
import { starterUnlocked, useStarter } from '../../../lib/starter';
import { CompanyChips } from '../../shared';
import { color, radius, shadow, space } from '../../../theme/v2';
import { Icon, Press } from '../../v2';
import { BellButton } from './BellButton';

export interface HomeHeaderProps {
  name?: string | null;
  photo?: string | null;
  /** Defaults to the person's unread notifications. */
  unread?: number;
  /** Defaults to opening the profile. */
  onProfile?: () => void;
  /** Defaults to opening notifications. */
  onBell?: () => void;
  /** The setup list comes before any campaign, so it leaves the chips out. */
  chips?: boolean;
  /** False leaves the profile button out. Defaults to hidden until a new creator has done every setup step. */
  profileButton?: boolean;
}

export function HomeHeader({ unread, onProfile, onBell, chips = true, profileButton }: HomeHeaderProps) {
  const router = useRouter();
  const { profile } = useAuth();
  const { unreadNotifications, openNotifications, noCampaign } = useCompany();
  // A new creator gets the profile button once the profile, legal details and bank are in and a first campaign is applied for.
  const meId = profile?.id ?? null;
  const onboarded = useStarter((s) => !noCampaign || (s.meId === meId && starterUnlocked(s.starter) && s.starter?.campaign !== 'none'));
  const showProfile = profileButton ?? onboarded;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 6, minHeight: 46 }}>
      {showProfile ? <Press
        accessibilityRole="button"
        accessibilityLabel="Your profile"
        onPress={onProfile ?? (() => router.push('/(creator)/profile'))}
        hitSlop={6}
        style={{ width: 40, height: 40, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', ...shadow.card }}
      >
        <Icon name="person" size={22} color={color.ink} />
      </Press> : null}
      {/* The slot holds the width when there is no campaign yet. */}
      <View style={{ flex: 1, minWidth: 0 }}>{chips ? <CompanyChips /> : null}</View>
      <BellButton count={unread ?? unreadNotifications} onPress={onBell ?? openNotifications} />
    </View>
  );
}

/** The header as a tab's fixed top row: screen gutters and the same gap under it on every tab. */
export function CreatorBar(props: HomeHeaderProps) {
  return (
    <View style={{ paddingHorizontal: space.screen, paddingBottom: 12 }}>
      <HomeHeader {...props} />
    </View>
  );
}
