// Loads the signed in creator's profile and shows the editor. Pushed from the
// profile screen, Settings or the Campaigns tab (onBack).
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

import { useAuth } from '../../lib/auth';
import type { CreatorResume } from '../../lib/marketplace';
import { uploadMyAvatar } from '../../lib/creator-settings-api';
import { useMyAvatar } from '../../lib/my-avatar';
import { loadMyResume, saveMyResume } from '../../lib/marketplace-api';
import { space } from '../../theme/v2';
import { LoadError } from '../admin/v2/posts/LoadError';
import { Screen, Skeleton, tap } from '../v2';
import { toast } from '../v2/Toast';
import { ResumeEditor, type Tab } from './ResumeEditor';

export function MyProfile({ onBack, onFinish, startTab }: { onBack: () => void; onFinish?: () => void; startTab?: Tab }) {
  const { profile, refreshProfile } = useAuth();
  const meId = profile?.id;
  // undefined while it loads, 'failed' when it could not be read: the editor
  // never opens on a blank it would then save over what is stored.
  const [resume, setResume] = useState<CreatorResume | null | undefined | 'failed'>(undefined);

  const [attempt, setAttempt] = useState(0);

  // The photo just picked shows at once, while it uploads.
  const stored = useMyAvatar();
  const [picked, setPicked] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const changePhoto = async () => {
    if (!meId || photoBusy) return;
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.9 });
    } catch {
      toast.error('Could not open your photos. Check photo access in Settings.');
      return;
    }
    const asset = result.canceled ? undefined : result.assets[0];
    if (!asset) return;
    const before = picked;
    setPicked(asset.uri);
    setPhotoBusy(true);
    try {
      await uploadMyAvatar(profile?.active_company_id, meId, asset.uri);
      await refreshProfile();
      tap();
    } catch (e) {
      setPicked(before);
      toast.error(e instanceof Error ? e.message : 'Could not update your photo. Try again.', { label: 'Retry', onPress: () => void changePhoto() });
    } finally {
      setPhotoBusy(false);
    }
  };

  useEffect(() => {
    if (!meId) return;
    let off = false;
    void loadMyResume(meId)
      .then((r) => {
        if (!off) setResume(r);
      })
      .catch(() => {
        if (!off) setResume('failed');
      });
    return () => {
      off = true;
    };
  }, [meId, attempt]);

  const retry = () => {
    setResume(undefined);
    setAttempt((n) => n + 1);
  };

  if (resume === undefined || resume === 'failed') {
    return (
      <Screen back={onBack} white>
        <View style={{ flex: 1, paddingHorizontal: space.screen, paddingTop: 8 }}>
          {resume === 'failed' ? (
            <LoadError onRetry={retry} what="your profile" />
          ) : (
            <>
              <Skeleton h={20} />
              <Skeleton h={40} />
              <Skeleton h={160} />
            </>
          )}
        </View>
      </Screen>
    );
  }
  return (
    <ResumeEditor
      resume={resume}
      onBack={onBack}
      onFinish={onFinish}
      startTab={startTab}
      name={profile?.full_name ?? null}
      photo={picked ?? stored}
      photoBusy={photoBusy}
      onPhoto={() => void changePhoto()}
      onSave={async (patch) => {
        await saveMyResume(patch);
      }}
    />
  );
}
