// Make the new accounts a campaign asks for: the guide with this company's
// username ideas, bio, photo and example account. Nothing is typed or uploaded
// here: the last button marks them made and opens Connect, which reads them.
import { useEffect, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { Directory, File, Paths } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library/legacy';
import { useRouter } from 'expo-router';

import { AccountsGuide } from '../../../components/creator/v2/campaign/AccountsGuide';
import { tap } from '../../../components/v2';
import { toast } from '../../../components/v2/Toast';
import { getAccountTemplate, suggestAccountNames, type AccountTemplate } from '../../../lib/account-template';
import { useAuth } from '../../../lib/auth';
import { useCompanyNiche } from '../../../lib/company-copy-api';
import { signedVerificationUrl } from '../../../lib/creator-accounts-api';
import { finishStepLocally, markAccountsMade, refreshSetupState } from '../../../lib/setup';

export default function AccountsScreen() {
  const router = useRouter();
  const { profile, refreshProfile } = useAuth();
  const company = useCompanyNiche();
  const companyId = profile?.active_company_id ?? null;
  const [template, setTemplate] = useState<AccountTemplate | null | undefined>(undefined);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [exampleUrl, setExampleUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!companyId) return;
    let live = true;
    void (async () => {
      const tpl = await getAccountTemplate(companyId).catch(() => null);
      const [photo, example] = await Promise.all([
        tpl?.profilePicturePath ? signedVerificationUrl(tpl.profilePicturePath).catch(() => null) : null,
        tpl?.exampleScreenshotPath ? signedVerificationUrl(tpl.exampleScreenshotPath).catch(() => null) : null,
      ]);
      if (!live) return;
      setPhotoUrl(photo);
      setExampleUrl(example);
      setTemplate(tpl);
    })();
    return () => {
      live = false;
    };
  }, [companyId]);

  const ideas = suggestAccountNames(profile?.full_name ?? 'Creator', company, template ? { usernames: template.usernameIdeas, displayName: template.displayName } : null);

  const savePhoto = async () => {
    if (!photoUrl || saving) return;
    setSaving(true);
    try {
      const permission = await MediaLibrary.requestPermissionsAsync(true);
      if (!permission.granted) throw new Error('Allow photo access in Settings to save this photo.');
      const dir = new Directory(Paths.cache, 'noni-downloads');
      if (!dir.exists) dir.create();
      const file = new File(dir, `profile-photo-${Date.now()}.jpg`);
      const downloaded = await File.downloadFileAsync(photoUrl, file);
      await MediaLibrary.saveToLibraryAsync(downloaded.uri);
      downloaded.delete();
      setSaved(true);
      tap();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'Could not save the photo. Try again.');
    } finally {
      setSaving(false);
    }
  };

  // Made both: Connect opens at once; the save runs behind it and only a failure says anything.
  const saveMade = async (meId: string, id: string): Promise<void> => {
    const local = finishStepLocally(id, meId, { made: 'done' });
    try {
      await markAccountsMade(meId, id);
      local.settle();
      await Promise.all([refreshProfile(), refreshSetupState(id, meId)]);
    } catch {
      local.settle();
      toast.error('Could not save that. Try again.', { label: 'Retry', onPress: () => void saveMade(meId, id) });
    }
  };

  const done = () => {
    if (!profile || !companyId) return;
    void saveMade(profile.id, companyId);
    router.replace('/(creator)/setup/connect');
  };

  return (
    <AccountsGuide
      // The guide starts once the company's own bio and photo are known, so its pages never change under the creator.
      key={template === undefined ? 'loading' : 'ready'}
      company={company.companyName}
      loading={template === undefined}
      usernames={ideas.usernames}
      names={ideas.displayNames}
      instagramBio={template?.instagramBio.trim() ?? ''}
      tiktokBio={template?.tiktokBio.trim() ?? ''}
      link={template?.instagramLink.trim() ?? ''}
      photoUrl={photoUrl}
      exampleUrl={exampleUrl}
      onCopy={(value) => {
        tap();
        void Clipboard.setStringAsync(value).then(() => toast.success('Copied'));
      }}
      onSavePhoto={() => void savePhoto()}
      savingPhoto={saving}
      photoSaved={saved}
      onBack={() => router.back()}
      onDone={done}
    />
  );
}
