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

/** One of the two on the Create screen: a card the size and look of the post type cards under it, icon disc over the label. */
function SourceCard({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ flex: 1, minWidth: 0, height: 116, borderRadius: 22, paddingTop: 16, paddingHorizontal: 18, backgroundColor: color.card, gap: 12, ...shadow.card }}
    >
      <View style={{ width: 48, height: 48, borderRadius: radius.pill, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={26} color={color.blueDeep} />
      </View>
      <Text numberOfLines={1} style={{ fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2, color: color.ink }}>
        {label}
      </Text>
    </Press>
  );
}

/** Top of the Create screen: Add link and Upload brief as two equal cards. */
export function CreateSources({ onLink, onUpload }: { onLink: () => void; onUpload: () => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <SourceCard icon="link" label="Add link" onPress={onLink} />
      <SourceCard icon="upload_file" label="Upload brief" onPress={onUpload} />
    </View>
  );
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
