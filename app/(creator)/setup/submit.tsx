// The last step of a campaign's setup: the connected accounts with a screen
// recording of each feed, sent to the campaign manager. The account names come
// from the connection (Upload-Post), so the creator types nothing.
import { useCallback, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useRouter } from 'expo-router';

import { SubmitView, type SubmitAccount } from '../../../components/creator/v2/campaign/SubmitView';
import { toast } from '../../../components/v2/Toast';
import { startAccountSubmission } from '../../../lib/account-submission';
import { getSocialConnectStatus, type SocialConnectStatus } from '../../../lib/admin-api';
import { useAuth } from '../../../lib/auth';
import { getCreatorAccount, type CreatorAccount } from '../../../lib/creator-accounts-api';
import { lastSubmitData } from '../../../lib/setup';
import { formatHandle, parseSocialAccount } from '../../../lib/social-accounts';

type Key = SubmitAccount['key'];

const ASK: Record<Key, { name: string; ask: string; minSeconds: number }> = {
  tiktok: { name: 'TikTok', ask: '15 seconds of your For You page', minSeconds: 15 },
  instagram: { name: 'Instagram', ask: '15 seconds of your Explore tab', minSeconds: 15 },
};
const KEYS: Key[] = ['tiktok', 'instagram'];

export default function SubmitScreen() {
  const router = useRouter();
  const { profile } = useAuth();
  // What the path just read for this campaign: the page opens drawn, then reads again behind it.
  const [known] = useState(() => (profile ? lastSubmitData(profile.active_company_id, profile.id) : null));
  const [account, setAccount] = useState<CreatorAccount | null>(known?.account ?? null);
  const [social, setSocial] = useState<SocialConnectStatus | null>(known?.social ?? null);
  const [loading, setLoading] = useState(known === null);
  const [sent, setSent] = useState(false);
  const [picked, setPicked] = useState<Partial<Record<Key, { uri: string; mimeType: string }>>>({});

  const load = useCallback(async () => {
    if (!profile) return;
    // A failed read keeps what is already on screen.
    const [row, status] = await Promise.all([getCreatorAccount(profile.active_company_id, profile.id).catch(() => undefined), getSocialConnectStatus().catch(() => null)]);
    if (row !== undefined) setAccount(row);
    if (status) setSocial(status);
    setLoading(false);
  }, [profile]);

  // Back from connecting: the accounts are read again.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const stored = (key: Key) => (key === 'tiktok' ? account?.tiktok_recording_path : account?.instagram_recording_path) ?? null;
  const info = (key: Key) => parseSocialAccount(social?.social_accounts?.[key]);
  const accounts: SubmitAccount[] = KEYS.map((key) => {
    const i = info(key);
    // The same name and @name the connect screen shows.
    const title = i.displayName ?? i.atName ?? i.handle;
    return { key, name: ASK[key].name, ask: ASK[key].ask, connected: i.connected, title, atName: i.atName && i.atName !== title ? formatHandle(i.atName) : null, avatar: i.avatar ?? null, recording: picked[key] ? 'picked' : stored(key) ? 'uploaded' : 'none' };
  });

  const pick = async (key: Key) => {
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['videos'],
        // Skip the slow iOS re-encode; screen recordings upload as they are.
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
      });
    } catch (e) {
      toast.error(e instanceof Error && e.message ? `Could not open your videos. ${e.message}` : 'Could not open your videos. Try again.');
      return;
    }
    const asset = result.canceled ? undefined : result.assets[0];
    if (!asset) return;
    const seconds = (asset.duration ?? 0) / 1000;
    if (seconds > 0 && seconds < ASK[key].minSeconds - 1) {
      toast.error(`That recording is too short. ${ASK[key].name} needs at least ${ASK[key].minSeconds} seconds.`);
      return;
    }
    setPicked((prev) => ({ ...prev, [key]: { uri: asset.uri, mimeType: asset.mimeType ?? 'video/mp4' } }));
  };

  const submit = () => {
    if (!profile) return;
    const source = (key: Key) => picked[key] ?? { path: stored(key) ?? '' };
    // The upload keeps running after this screen closes, so nobody waits on a spinner while a recording goes up.
    startAccountSubmission({
      companyId: profile.active_company_id,
      creatorId: profile.id,
      // A connection that gave no name keeps the one sent before, if any.
      tiktokHandle: (info('tiktok').atName ?? info('tiktok').handle)?.replace(/^@/, '') ?? account?.tiktok_handle ?? '',
      instagramHandle: (info('instagram').atName ?? info('instagram').handle)?.replace(/^@/, '') ?? account?.instagram_handle ?? '',
      instagramScreenshotPath: account?.instagram_screenshot_path ?? null,
      tiktokScreenshotPath: account?.tiktok_screenshot_path ?? null,
      instagramRecording: source('instagram'),
      tiktokRecording: source('tiktok'),
    });
    setPicked({});
    setSent(true);
  };

  const status = account?.status === 'pending' || account?.status === 'approved' ? account.status : account?.reason ? 'needs_changes' : null;

  return (
    <SubmitView
      loading={loading}
      accounts={accounts}
      status={status}
      reason={account?.reason}
      sent={sent}
      onConnect={() => router.push('/(creator)/setup/connect')}
      onPick={(key) => void pick(key)}
      onSubmit={submit}
      onDone={() => router.back()}
    />
  );
}
