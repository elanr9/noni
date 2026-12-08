// A social platform as its app icon: the brand's colour with its glyph in
// white. `round` draws a disc instead of the rounded square.
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { color, radius } from '../../theme/v2';
import { Icon, InstagramFill, InstagramMark, TikTokMark } from '../v2';

export type SocialKey = 'tiktok' | 'instagram' | 'facebook' | 'youtube' | 'linkedin' | 'x';

export const YOUTUBE_RED = '#FF0000';
export const LINKEDIN_BLUE = '#0A66C2';
export const FACEBOOK_BLUE = '#1877F2';

/** The "in" of the LinkedIn logo, without its square. */
const LINKEDIN_IN =
  'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452z';
/** The "f" of the Facebook logo, without its disc. */
const FACEBOOK_F = 'M13.5 21v-7.5h2.53l.38-2.94H13.5V8.69c0-.85.24-1.43 1.46-1.43h1.56V4.63a20.9 20.9 0 0 0-2.27-.13c-2.25 0-3.79 1.37-3.79 3.9v2.16H7.92v2.94h2.54V21z';
const X_LOGO = 'M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z';

export function SocialMark({ k, size = 40, round = false }: { k: SocialKey; size?: number; round?: boolean }) {
  const r = round ? radius.pill : Math.round(size * 0.28);
  const box = { width: size, height: size, borderRadius: r, alignItems: 'center' as const, justifyContent: 'center' as const };
  const glyph = Math.round(size * 0.5);
  if (k === 'instagram') {
    return (
      <InstagramFill radius={r} style={box}>
        {/* Its own layer: on web the gradient is positioned and would paint over a bare glyph. */}
        <View style={{ zIndex: 1 }}>
          <InstagramMark size={Math.round(size * 0.56)} />
        </View>
      </InstagramFill>
    );
  }
  if (k === 'tiktok') {
    return (
      <View style={[box, { backgroundColor: color.ink }]}>
        <TikTokMark size={Math.round(size * 0.56)} />
      </View>
    );
  }
  if (k === 'youtube') {
    return (
      <View style={[box, { backgroundColor: YOUTUBE_RED }]}>
        <Icon name="play_arrow" size={Math.round(size * 0.66)} color={color.white} />
      </View>
    );
  }
  if (k === 'facebook') {
    return (
      <View style={[box, { backgroundColor: FACEBOOK_BLUE }]}>
        <Svg width={Math.round(size * 0.62)} height={Math.round(size * 0.62)} viewBox="0 0 24 24" fill={color.white}>
          <Path d={FACEBOOK_F} />
        </Svg>
      </View>
    );
  }
  return (
    <View style={[box, { backgroundColor: k === 'linkedin' ? LINKEDIN_BLUE : color.ink }]}>
      <Svg width={glyph} height={glyph} viewBox={k === 'linkedin' ? '2 2 20 20' : '0 0 24 24'} fill={color.white}>
        <Path d={k === 'linkedin' ? LINKEDIN_IN : X_LOGO} />
      </Svg>
    </View>
  );
}
