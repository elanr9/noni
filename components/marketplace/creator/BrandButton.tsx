// The footer button in the company's own colour, same shape as the kit Button.
import { Text } from 'react-native';

import { coverColor, isLightColor } from '../../../lib/marketplace';
import { color, control, radius } from '../../../theme/v2';
import { Press } from '../../v2';

/** The colour charts and icons take: the company's, or Noni blue when theirs is too pale to read on white. */
export function brandAccent(hex: string | null | undefined): string {
  const c = coverColor(hex);
  return isLightColor(c) ? color.blue : c;
}

export function BrandButton({ label, onPress, brand, disabled }: { label: string; onPress?: () => void; brand: string | null | undefined; disabled?: boolean }) {
  const bg = coverColor(brand);
  const fg = isLightColor(bg) ? color.ink : color.white;
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={{ flex: 1, height: control.button, paddingHorizontal: 24, borderRadius: radius.pill, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}
    >
      <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: '700', color: fg }}>
        {label}
      </Text>
    </Press>
  );
}
