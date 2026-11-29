// Shown in place of figures when the posts store failed to load and has
// nothing to show, so a dropped connection never reads as zero views.
// Also the not-found card for a post or creator that isn't in the company.
import { Text } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { color, motion, radius, shadow } from '../../../../theme/v2';
import { Button, Icon, type IconName } from '../../../v2';

export interface StateCardProps {
  icon: IconName;
  title: string;
  action?: { label: string; onPress: () => void };
}

export function StateCard({ icon, title, action }: StateCardProps) {
  return (
    <Animated.View entering={FadeInDown.duration(motion.tabIn).easing(motion.tabEase)} style={{ backgroundColor: color.card, borderRadius: radius.card, paddingVertical: 24, paddingHorizontal: 20, alignItems: 'center', gap: 8, ...shadow.card }}>
      <Icon name={icon} size={32} color={color.grey3} style={{ width: 44, height: 44, lineHeight: 44 }} />
      <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: '700', color: color.ink, textAlign: 'center' }}>{title}</Text>
      {action ? <Button variant="secondary" label={action.label} icon="refresh" onPress={action.onPress} style={{ flex: 0, alignSelf: 'stretch', marginTop: 8 }} /> : null}
    </Animated.View>
  );
}

export function LoadError({ onRetry, what = 'your posts' }: { onRetry: () => void; what?: string }) {
  return <StateCard icon="cloud_off" title={`Couldn't load ${what}`} action={{ label: 'Try again', onPress: onRetry }} />;
}
