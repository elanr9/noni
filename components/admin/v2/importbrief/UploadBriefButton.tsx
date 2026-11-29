import { Text, View } from 'react-native';

import { color, radius, shadow } from '../../../../theme/v2';
import { Icon, Press, type IconName } from '../../../v2';

function Pill({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ flex: 1, height: 44, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: color.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, ...shadow.card }}
    >
      <Icon name={icon} size={20} weight={700} color={color.blue} />
      <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '700', color: color.ink }}>
        {label}
      </Text>
    </Press>
  );
}

/** White pill at the top of the Briefs tab: opens Upload brief. */
export function UploadBriefButton({ onPress }: { onPress: () => void }) {
  return <Pill icon="upload_file" label="Upload brief" onPress={onPress} />;
}

/** White pill at the top of the Briefs tab: a TikTok or Instagram post in, that post for this company out. */
export function AddLinkButton({ onPress }: { onPress: () => void }) {
  return <Pill icon="link" label="Add link" onPress={onPress} />;
}

/** The two ways to bring a post in from outside, side by side: a link on the left, a brief on the right. */
export function BriefSources({ onLink, onUpload }: { onLink: () => void; onUpload: () => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12 }}>
      <AddLinkButton onPress={onLink} />
      <UploadBriefButton onPress={onUpload} />
    </View>
  );
}
