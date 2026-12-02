// Connect the creator's TikTok and Instagram: one card each with its own
// Connect button, the handle and a green check once linked, and Accounts
// connected! when both are in. Linking runs through Upload-Post.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { useFocusEffect, useRouter } from 'expo-router';

import { DoneScreen } from '../../../components/creator/v2/campaign/DoneScreen';
import { PlatformBadge } from '../../../components/creator/v2/setup/PlatformBadge';
import { Button, Icon, Press, Screen, Sheet, Skeleton } from '../../../components/v2';
import { toast } from '../../../components/v2/Toast';
import { disconnectSocialAccounts, getSocialConnectStatus, getSocialConnectUrl, type SocialConnectStatus } from '../../../lib/admin-api';
import { useAuth } from '../../../lib/auth';
import { confirmOwnAccounts, refreshSetupState } from '../../../lib/setup';
import { formatHandle, parseSocialAccount, type SocialAccountInfo } from '../../../lib/social-accounts';
import { color, radius, shadow, space, text } from '../../../theme/v2';

type Platform = 'tiktok' | 'instagram';

const PLATFORMS: { key: Platform; label: string }[] = [
  { key: 'tiktok', label: 'TikTok' },
  { key: 'instagram', label: 'Instagram' },
];

// Upload-Post finishes the handshake a beat after the browser closes, so the
// screen re-checks a few times instead of asking the creator to pull to refresh.
const POLL_ATTEMPTS = 6;
const POLL_INTERVAL_MS = 1500;

/**
 * Instagram's consent page lives on www.instagram.com, which the Instagram app
 * claims as a universal link; ASWebAuthenticationSession keeps it in the
 * browser, so the consent screen loads where it belongs.
 */
const RETURN_URL = 'noni://social-connected';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function accountsOf(status: SocialConnectStatus | null): Record<Platform, SocialAccountInfo> {
  const raw = status?.social_accounts ?? {};
  return { instagram: parseSocialAccount(raw.instagram), tiktok: parseSocialAccount(raw.tiktok) };
}

function PlatformCard({ platform, label, info, loading, busy, disabled, onConnect }: { platform: Platform; label: string; info: SocialAccountInfo; loading: boolean; busy: boolean; disabled: boolean; onConnect: () => void }) {
  const done = info.connected;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, height: 88, paddingHorizontal: 16, marginBottom: space.cardGap, borderRadius: 24, backgroundColor: color.card, ...shadow.card }}>
      <PlatformBadge platform={platform} size={52} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 19, lineHeight: 24, fontWeight: '800', letterSpacing: -0.3, color: color.ink }}>{label}</Text>
        {done && info.handle ? (
          <Text numberOfLines={1} style={{ marginTop: 2, fontSize: 15, fontWeight: '500', color: color.grey4 }}>
            {formatHandle(info.handle)}
          </Text>
        ) : null}
      </View>
      {loading ? (
        <Skeleton w={96} h={36} r={18} style={{ marginBottom: 0, backgroundColor: color.grey1, boxShadow: 'none' }} />
      ) : done ? (
        <View accessibilityLabel={`${label} connected`} style={{ width: 36, height: 36, borderRadius: radius.pill, backgroundColor: color.green, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="check" size={22} weight={700} color={color.white} />
        </View>
      ) : (
        <Button pill label={busy ? 'Opening' : 'Connect'} disabled={disabled} onPress={onConnect} />
      )}
    </View>
  );
}

export default function ConnectAccountsScreen() {
  const router = useRouter();
  const { profile } = useAuth();

  const [status, setStatus] = useState<SocialConnectStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<Platform | null>(null);
  const [celebrating, setCelebrating] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [proOpen, setProOpen] = useState(false);
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const [unlinking, setUnlinking] = useState(false);

  const alive = useRef(true);
  const celebrated = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(async (): Promise<SocialConnectStatus | null> => {
    const next = await getSocialConnectStatus().catch(() => null);
    if (!alive.current) return next;
    if (next !== null) setStatus(next);
    setLoading(false);
    return next;
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const accounts = accountsOf(status);
  const allConnected = accounts.tiktok.connected && accounts.instagram.connected;

  useEffect(() => {
    if (!allConnected || celebrated.current) return;
    if (profile !== null) {
      const companyId = profile.active_company_id;
      // Brought in by the company: linking both is the last step, so the server approves the accounts (false for anyone who applied).
      void confirmOwnAccounts(companyId, { tiktok: accounts.tiktok.handle, instagram: accounts.instagram.handle })
        .catch(() => false)
        .then(() => refreshSetupState(companyId, profile.id))
        .catch(() => undefined);
    }
    // Only a link that just happened gets the celebration; arriving already connected does not replay it.
    celebrated.current = true;
    if (attempted) setCelebrating(true);
  }, [allConnected, attempted, profile, accounts.tiktok.handle, accounts.instagram.handle]);

  /** Re-reads until this platform shows linked, or gives up. */
  const pollFor = useCallback(
    async (platform: Platform): Promise<boolean> => {
      for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt += 1) {
        const next = await load();
        if (!alive.current) return false;
        if (accountsOf(next)[platform].connected) return true;
        await wait(POLL_INTERVAL_MS);
        if (!alive.current) return false;
      }
      return false;
    },
    [load],
  );

  const connect = async (platform: Platform) => {
    if (busy) return;
    setBusy(platform);
    try {
      const url = await getSocialConnectUrl(platform);
      setAttempted(true);
      const result = await WebBrowser.openAuthSessionAsync(url, RETURN_URL);
      const linked = await pollFor(platform);
      // Instagram only links a professional account: say how, once they have tried and it did not take.
      if (!linked && platform === 'instagram' && result.type !== 'cancel' && alive.current) setProOpen(true);
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'Could not open that. Try again.');
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const disconnect = async () => {
    if (unlinking) return;
    setUnlinking(true);
    try {
      await disconnectSocialAccounts();
      if (!alive.current) return;
      setUnlinkOpen(false);
      toast.success('Accounts unlinked');
      celebrated.current = false;
      setAttempted(false);
      setStatus({ profile: null, social_accounts: {} });
      if (profile !== null) void refreshSetupState(profile.active_company_id, profile.id).catch(() => undefined);
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'Could not unlink. Try again.');
    } finally {
      if (alive.current) setUnlinking(false);
    }
  };

  if (celebrating) {
    return (
      <DoneScreen title="Accounts connected!" onDone={() => router.back()}>
        <Text style={{ marginTop: 10, fontSize: 17, fontWeight: '600', color: color.grey4, textAlign: 'center' }}>
          {[accounts.tiktok.handle, accounts.instagram.handle]
            .filter((h): h is string => !!h)
            .map(formatHandle)
            .join('  ·  ')}
        </Text>
      </DoneScreen>
    );
  }

  const anyConnected = accounts.tiktok.connected || accounts.instagram.connected;

  return (
    <>
      <Screen back footer={allConnected ? <Button label="Done" onPress={() => router.back()} /> : undefined}>
        <View style={{ flex: 1, paddingHorizontal: space.screen }}>
          <Text style={[text.title, { marginTop: 8, marginBottom: 24 }]}>Connect your accounts</Text>
          {PLATFORMS.map((p) => (
            <PlatformCard
              key={p.key}
              platform={p.key}
              label={p.label}
              info={accounts[p.key]}
              loading={loading}
              busy={busy === p.key}
              disabled={busy !== null}
              onConnect={() => void connect(p.key)}
            />
          ))}
          <View style={{ flex: 1 }} />
          {anyConnected ? (
            <Press accessibilityRole="button" accessibilityLabel="Unlink accounts" onPress={() => setUnlinkOpen(true)} hitSlop={8} style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 }}>
              <Text style={[text.meta, { fontSize: 14, fontWeight: '600', color: color.grey4 }]}>Unlink accounts</Text>
            </Press>
          ) : null}
        </View>
      </Screen>

      <Sheet
        open={proOpen}
        onClose={() => setProOpen(false)}
        title="Switch to a professional account"
        footer={
          <Button
            label="Try again"
            onPress={() => {
              setProOpen(false);
              void connect('instagram');
            }}
          />
        }
      >
        <Text style={[text.body, { color: color.grey4 }]}>In Instagram: Settings, Account type and tools, Switch to professional account, Creator.</Text>
      </Sheet>

      <Sheet
        open={unlinkOpen}
        onClose={unlinking ? () => undefined : () => setUnlinkOpen(false)}
        title="Unlink your accounts?"
        footer={
          <>
            <Button variant="quiet" label="Keep linked" disabled={unlinking} onPress={() => setUnlinkOpen(false)} />
            <Button variant="ink" label={unlinking ? 'Unlinking' : 'Unlink'} disabled={unlinking} onPress={() => void disconnect()} />
          </>
        }
      >
        <Text style={[text.body, { color: color.grey4 }]}>Posts stop publishing until you connect again.</Text>
      </Sheet>
    </>
  );
}
