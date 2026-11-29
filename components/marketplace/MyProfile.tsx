// Loads the signed in creator's profile and shows the editor. Pushed from the
// profile screen, Settings or the Campaigns tab (onBack).
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '../../lib/auth';
import type { CreatorResume } from '../../lib/marketplace';
import { loadMyResume, saveMyResume } from '../../lib/marketplace-api';
import { space } from '../../theme/v2';
import { LoadError } from '../admin/v2/posts/LoadError';
import { Screen, Skeleton } from '../v2';
import { ResumeEditor, type Tab } from './ResumeEditor';

export function MyProfile({ onBack, startTab }: { onBack?: () => void; startTab?: Tab }) {
  const { profile } = useAuth();
  const meId = profile?.id;
  // undefined while it loads, 'failed' when it could not be read: the editor
  // never opens on a blank it would then save over what is stored.
  const [resume, setResume] = useState<CreatorResume | null | undefined | 'failed'>(undefined);

  const [attempt, setAttempt] = useState(0);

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
      <Screen back={onBack} title="Edit profile" tabRoot={!onBack}>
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
      startTab={startTab}
      onSave={async (patch) => {
        await saveMyResume(patch);
      }}
    />
  );
}
