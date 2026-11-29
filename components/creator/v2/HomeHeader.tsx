// The top of Home in every state: the creator's photo (their profile), the
// company chips when they are in more than one campaign, and the bell.
import { View } from 'react-native';

import { CompanyChips } from '../../shared';
import { Avatar, Press } from '../../v2';
import { BellButton } from './BellButton';

export interface HomeHeaderProps {
  name?: string | null;
  photo?: string | null;
  unread: number;
  onProfile: () => void;
  onBell: () => void;
  /** The setup list belongs to one campaign, so it leaves the chips out. */
  chips?: boolean;
}

export function HomeHeader({ name, photo, unread, onProfile, onBell, chips = true }: HomeHeaderProps) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 6, minHeight: 46 }}>
      <Press accessibilityRole="button" accessibilityLabel="Your profile" onPress={onProfile} hitSlop={6} scaleTo={0.92}>
        <Avatar name={name ?? undefined} photo={photo} size={40} ring={false} />
      </Press>
      {/* The chips draw nothing for a creator in one campaign, so the slot holds the width either way. */}
      <View style={{ flex: 1, minWidth: 0 }}>{chips ? <CompanyChips /> : null}</View>
      <BellButton count={unread} onPress={onBell} />
    </View>
  );
}
