// The dense campaign row the creator's lists are made of: logo tile, company
// name, one line under it (on Explore what a month pays, in green), and on
// the right where the creator stands or a chevron. Rows sit together in one white card with hairlines between them.
import { Children, type ReactNode } from 'react';
import { Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { color, radius, shadow, space, text, type Tone } from '../../../theme/v2';
import { Chip, Icon, Press, Skeleton } from '../../v2';
import { UnreadDot } from '../parts';
import { LogoTile } from './LogoTile';

const LOGO = 48;
const PAD_X = 14;
const PAD_Y = 10;

/** One white card holding rows, a hairline between each from the text edge. */
export function RowList({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const rows = Children.toArray(children);
  return (
    <View style={[{ backgroundColor: color.card, borderRadius: radius.card, marginBottom: space.cardGap, ...shadow.card }, style]}>
      {rows.map((row, i) => (
        <View key={i}>
          {i > 0 ? <View style={{ height: 1, marginLeft: PAD_X + LOGO + 12, backgroundColor: color.grey1 }} /> : null}
          {row}
        </View>
      ))}
    </View>
  );
}

export interface CampaignRowProps {
  name: string;
  logoPath: string | null;
  brandColor?: string | null;
  companyId: string;
  /** The line under the name. */
  line?: string | null;
  /** Draw the line in ink (a company's own words) instead of grey. */
  lineInk?: boolean;
  /** Where the creator stands; a chevron when there is nothing to say. */
  state?: { label: string; tone: Tone } | null;
  /** A small extra chip before the state, such as spots left. */
  boost?: { label: string; tone: Tone } | null;
  /** Fit for this creator as a percent, drawn quietly before the chevron. Left out on a row with a state. */
  fit?: number | null;
  /** What a month pays ("$600–$1.5k"), drawn green under the name in place of the line. */
  pay?: string | null;
  /** Blue dot after the name: new to this creator. */
  fresh?: boolean;
  /** Pink dot on the logo: unread messages. */
  unread?: boolean;
  /** Position in the list, for the staggered entrance. */
  index?: number;
  onPress?: () => void;
  accessibilityLabel?: string;
}

export function CampaignRow({ name, logoPath, brandColor, companyId, line, lineInk, state, boost, fit, pay, fresh, unread, index = 0, onPress, accessibilityLabel }: CampaignRowProps) {
  const body = (
    <>
      <View>
        <LogoTile name={name} logoPath={logoPath} brandColor={brandColor} companyId={companyId} size={LOGO} />
        {unread ? <UnreadDot style={{ position: 'absolute', top: -4, right: -4 }} /> : null}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text numberOfLines={1} style={[text.row, { flexShrink: 1 }]}>{name}</Text>
          {fresh ? <Animated.View entering={FadeIn.duration(180)} accessibilityLabel="New" style={{ width: 8, height: 8, borderRadius: radius.pill, backgroundColor: color.blue }} /> : null}
        </View>
        {pay ? (
          <Text allowFontScaling={false} numberOfLines={1} style={{ fontSize: 17, lineHeight: 22, fontWeight: '800', letterSpacing: -0.2, color: color.green, fontVariant: ['tabular-nums'] }}>
            {pay}
            <Text style={{ fontSize: 14, fontWeight: '500', letterSpacing: 0, color: color.grey4 }}>{'\u200A'}/month</Text>
          </Text>
        ) : line ? <Text numberOfLines={1} style={[text.meta, { fontSize: 14, fontVariant: ['tabular-nums'], color: lineInk ? color.ink : color.grey4 }]}>{line}</Text> : null}
      </View>
      {boost ? <Chip small label={boost.label} tone={boost.tone} style={{ alignSelf: 'center' }} /> : null}
      {!state && typeof fit === 'number' ? <Text style={{ fontSize: 13, fontWeight: '600', color: color.grey4, fontVariant: ['tabular-nums'], marginRight: -6 }}>{fit}% fit</Text> : null}
      {state ? <Chip small label={state.label} tone={state.tone} style={{ alignSelf: 'center' }} /> : onPress ? <Icon name="chevron_right" size={22} color={color.grey3} /> : null}
    </>
  );
  const rowStyle: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: PAD_Y, paddingLeft: PAD_X, paddingRight: state ? PAD_X : 10 };
  return (
    <Animated.View entering={FadeInDown.delay(Math.min(index, 10) * 28).duration(220)}>
      {onPress ? (
        <Press onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={rowStyle}>
          {body}
        </Press>
      ) : (
        <View accessibilityLabel={accessibilityLabel} style={rowStyle}>
          {body}
        </View>
      )}
    </Animated.View>
  );
}

/** The loading shape of a list: the same card, grey blocks where the logo and two lines go. */
export function RowListSkeleton({ rows = 6 }: { rows?: number }) {
  const flat: ViewStyle = { marginBottom: 0, boxShadow: 'none', backgroundColor: color.grey1 };
  return (
    <RowList>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: PAD_Y, paddingHorizontal: PAD_X }}>
          <Skeleton h={LOGO} w={LOGO} r={Math.round(LOGO * 0.28)} style={flat} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton h={14} w={i % 2 ? '46%' : '58%'} r={7} style={flat} />
            <Skeleton h={12} w={i % 2 ? '62%' : '50%'} r={6} style={flat} />
          </View>
        </View>
      ))}
    </RowList>
  );
}
