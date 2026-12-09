// No campaign is open to this creator right now. Said with some life: a blue
// disc, that more are on the way, and to look again soon.
import { Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { color, radius } from '../../../theme/v2';
import { Icon } from '../../v2';

export function NoCampaigns() {
  return (
    <Animated.View entering={FadeIn.duration(220)} accessibilityRole="text" style={{ alignItems: 'center', paddingHorizontal: 32 }}>
      <View style={{ width: 84, height: 84, borderRadius: radius.pill, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="rocket_launch" size={42} color={color.blue} style={{ width: 48, height: 48, lineHeight: 48 }} />
      </View>
      <Text style={{ marginTop: 18, textAlign: 'center', fontSize: 26, lineHeight: 31, fontWeight: '800', letterSpacing: -0.6, color: color.ink }}>New campaigns are coming!</Text>
      <Text style={{ marginTop: 8, textAlign: 'center', fontSize: 17, lineHeight: 23, fontWeight: '600', color: color.grey4 }}>Check back soon, more open every week</Text>
    </Animated.View>
  );
}
