// Empty, error and first-run states for the Review screens.
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { color, control, text } from '../../../../theme/v2';
import { Button, Card, Icon, type IconName } from '../../../v2';

/** A card for a screen with nothing to show: one grey icon, a title of 2 to 4 words, then the buttons. No sentence under the title. */
export function StateCard({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return (
    <Animated.View entering={FadeIn.duration(260)}>
      <Card style={{ alignItems: 'center', paddingVertical: 28, paddingHorizontal: 20 }}>
        <Icon name={icon} size={32} color={color.grey3} style={{ width: 44, height: 44, lineHeight: 44 }} />
        <Text style={[text.card, { textAlign: 'center', marginTop: 8 }]}>{title}</Text>
        {children ? <View style={{ alignSelf: 'stretch', gap: 8, marginTop: 18 }}>{children}</View> : null}
      </Card>
    </Animated.View>
  );
}

/** Could not load: says so and offers Retry. */
export function ErrorCard({ onRetry }: { message?: string | null; onRetry: () => void }) {
  return (
    <StateCard icon="cloud_off" title="Could not load">
      <View style={{ flexDirection: 'row' }}>
        <Button label="Retry" icon="refresh" variant="secondary" onPress={onRetry} />
      </View>
    </StateCard>
  );
}

export interface LaneEmptyProps {
  icon: IconName;
  /** 2 to 4 plain words. */
  title: string;
  /** The one thing to do from here, when there is one. */
  action?: string;
  actionIcon?: IconName;
  onAction?: () => void;
}

const EMPTY_ICON = 48;

/** A Review lane with nothing in it: one plain grey icon, the title and one button. No color, nothing moves. */
export function LaneEmpty({ icon, title, action, actionIcon, onAction }: LaneEmptyProps) {
  return (
    <View style={{ flex: 1, minHeight: 300, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 24 }}>
      {/* The line box is taller than the glyph: at this size a line as tall as the font clips the top of round icons on iOS. */}
      <Icon name={icon} size={EMPTY_ICON} color={color.grey3} style={{ width: EMPTY_ICON + 16, height: EMPTY_ICON + 16, lineHeight: EMPTY_ICON + 16 }} />
      <Text style={[text.card, { textAlign: 'center', marginTop: 12 }]}>{title}</Text>
      {action ? (
        <View style={{ flexDirection: 'row', width: 200, marginTop: 20 }}>
          <Button label={action} icon={actionIcon} variant="secondary" onPress={onAction} />
        </View>
      ) : (
        // No button on this lane: keep its space, so the icon and title sit where they do on the other lanes.
        <View style={{ height: control.button, marginTop: 20 }} />
      )}
    </View>
  );
}
