// The last step of a campaign's setup: the connected accounts with a screen
// recording of each feed, sent to the campaign manager. The account names come
// from the connection (Upload-Post), so the creator types nothing.
import { useCallback, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useRouter } from 'expo-router';

import { SubmitView, type SubmitAccount } from '../../../components/creator/v2/campaign/SubmitView';
import { toast } from '../../../components/v2/Toast';
import { clearAccountSubmission, startAccountSubmission } from '../../../lib/account-submission';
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
/** Storage takes 50 MB a file; the small copy reaches this at about three minutes. */
const MAX_RECORDING_BYTES = 49 * 1024 * 1024;

export default function SubmitScreen() {
  const router = useRouter();
  const { profile } = useAuth();
  // What the path just read for this campaign: the page opens drawn, then reads again behind it.
  const [known] = useState(() => (profile ? lastSubmitData(profile.active_company_id, profile.id) : null));
  const [account, setAccount] = useState<CreatorAccount | null>(known?.account ?? null);
  const [social, setSocial] = useState<SocialConnectStatus | null>(known?.social ?? null);
  const [loading, setLoading] = useState(known === null);
  const [sent, setSent] = useState(false);
  // Sent is only ever shown once the recordings and the request have reached the server.
  const [sending, setSending] = useState(false);
  // Picked and being made small: the card shows it working, since the photo picker has already closed.
  const [preparing, setPreparing] = useState<Key | null>(null);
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
    setPreparing(key);
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['videos'],
        // A screen recording straight off the phone is far past what storage takes (a 33 second one did not send).
        // The picker hands over a small copy, so nobody trims or shrinks anything. Measured on a real 33 second
        // iPhone screen recording: 63 MB as recorded, 23 MB at 720p, 10 MB at this size (316 by 640, enough to see
        // what is in a feed). Storage's 50 MB is then about three minutes of recording.
        videoExportPreset: ImagePicker.VideoExportPreset.H264_640x480,
      });
    } catch (e) {
      toast.error(e instanceof Error && e.message ? `Could not open your videos. ${e.message}` : 'Could not open your videos. Try again.');
      return;
    } finally {
      setPreparing(null);
    }
    const asset = result.canceled ? undefined : result.assets[0];
    if (!asset) return;
    const seconds = (asset.duration ?? 0) / 1000;
    if (seconds > 0 && seconds < ASK[key].minSeconds - 1) {
      toast.error(`That recording is too short. ${ASK[key].name} needs at least ${ASK[key].minSeconds} seconds.`);
      return;
    }
    // Caught here, where another can be picked, never after Send.
    if ((asset.fileSize ?? 0) > MAX_RECORDING_BYTES) {
      toast.error('That recording is over 3 minutes. Pick a shorter one.');
      return;
    }
    setPicked((prev) => ({ ...prev, [key]: { uri: asset.uri, mimeType: asset.mimeType ?? 'video/mp4' } }));
  };

  const submit = async () => {
    if (!profile || sending) return;
    const source = (key: Key) => picked[key] ?? { path: stored(key) ?? '' };
    setSending(true);
    const error = await startAccountSubmission({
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
    setSending(false);
    if (error) {
      toast.error(`That did not send. ${error}`);
      // Said here, so Home does not say it again.
      clearAccountSubmission();
      return;
    }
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
      sending={sending}
      preparing={preparing}
      onConnect={() => router.push('/(creator)/setup/connect')}
      onPick={(key) => void pick(key)}
      onSubmit={() => void submit()}
      onDone={() => router.back()}
    />
  );
}
