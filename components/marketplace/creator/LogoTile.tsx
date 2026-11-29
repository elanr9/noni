// A company's logo on a rounded square. With no logo (or one that fails to
// load) it is the company's own colour with its initial.
import { useState } from 'react';
import { Image, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { companyLogoUrl } from '../../../lib/companies-api';
import { coverColor, isLightColor } from '../../../lib/marketplace';
import { color } from '../../../theme/v2';
import { companyTone } from '../../shared/CompanyMark';

export interface LogoTileProps {
  name: string;
  /** A path in the company-logos bucket, or a full URL. */
  logoPath?: string | null;
  /** The campaign's colour; without it the tile takes the company's steady tint. */
  brandColor?: string | null;
  companyId?: string;
  size?: number;
  style?: StyleProp<ViewStyle>;
}

function logoUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return /^(https?:|data:)/.test(path) ? path : companyLogoUrl(path);
}

export function LogoTile({ name, logoPath, brandColor, companyId, size = 48, style }: LogoTileProps) {
  const url = logoUrl(logoPath);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showLogo = url !== null && failedUrl !== url;
  const r = Math.round(size * 0.28);
  let bg: string;
  let fg: string;
  if (brandColor) {
    bg = coverColor(brandColor);
    fg = isLightColor(bg) ? color.ink : color.white;
  } else {
    [bg, fg] = companyTone(companyId ?? name);
  }
  return (
    <View
      accessibilityLabel={name}
      style={[{ width: size, height: size, borderRadius: r, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', flexShrink: 0, backgroundColor: showLogo ? color.white : bg }, style]}
    >
      {showLogo ? (
        <>
          <Image source={{ uri: url }} onError={() => setFailedUrl(url)} resizeMode="cover" style={{ width: size, height: size }} />
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: r, borderWidth: 1, borderColor: color.grey2 }} />
        </>
      ) : (
        <Text allowFontScaling={false} style={{ fontSize: Math.round(size * 0.46), fontWeight: '800', letterSpacing: -0.2, color: fg }}>
          {name.trim().charAt(0).toUpperCase() || '?'}
        </Text>
      )}
    </View>
  );
}
