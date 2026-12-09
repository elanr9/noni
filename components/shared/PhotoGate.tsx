// Everyone has a profile photo (owner 2026-12-08): anyone signed in without one, creator or manager, sees this
// before anything else. Tap the circle or Choose photo, crop it round, Save. The app opens once it is saved.
import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../../lib/auth';
import { uploadMyAvatar } from '../../lib/creator-settings-api';
import { color, radius, shadow } from '../../theme/v2';
import { Button, Icon, Press } from '../v2';
import { useAvatarPicker } from '../v2/AvatarCropper';
import { toast } from '../v2/Toast';

const SIZE = 176;

export function PhotoGate() {
  const insets = useSafeAreaInsets();
  const { profile, refreshProfile } = useAuth();
  const avatar = useAvatarPicker();
  const [photo, setPhoto] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const pick = async () => {
    if (saving) return;
    const uri = await avatar.pick().catch(() => null);
    if (uri) setPhoto(uri);
  };

  const save = async () => {
    if (!profile || !photo || saving) return;
    setSaving(true);
    try {
      await uploadMyAvatar(profile.active_company_id ?? null, profile.id, photo);
      await refreshProfile();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save your photo. Try again.");
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: color.bg, paddingTop: insets.top, paddingBottom: insets.bottom + 16, paddingHorizontal: 24 }}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 28 }}>
        <Press accessibilityRole="button" accessibilityLabel={photo ? 'Change photo' : 'Choose photo'} onPress={() => void pick()} style={{ width: SIZE, height: SIZE }}>
          <View style={{ width: SIZE, height: SIZE, borderRadius: radius.pill, overflow: 'hidden', backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', ...shadow.card }}>
            {photo ? <Image source={{ uri: photo }} style={{ width: SIZE, height: SIZE }} /> : <Icon name="person" size={84} color={color.grey3} />}
          </View>
          <View style={{ position: 'absolute', right: 6, bottom: 6, width: 44, height: 44, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: color.bg }}>
            <Icon name="photo_camera" size={20} color={color.white} />
          </View>
        </Press>
        <Text style={{ fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6, color: color.ink, textAlign: 'center' }}>Add a photo</Text>
      </View>
      {photo ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Button variant="secondary" label="Change" disabled={saving} onPress={() => void pick()} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label={saving ? 'Saving' : 'Save'} disabled={saving} onPress={() => void save()} />
          </View>
        </View>
      ) : (
        <Button label="Choose photo" onPress={() => void pick()} />
      )}
      {avatar.element}
    </View>
  );
}
