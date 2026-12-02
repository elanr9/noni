import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { useFocusEffect, useRouter } from 'expo-router';

import { DoneScreen } from '../../../components/creator/v2/campaign/DoneScreen';
import { PlatformBadge } from '../../../components/creator/v2/setup/PlatformBadge';
import { Notice } from '../../../components/creator/v2/setup/SetupParts';
import { Button, Icon, Press, Screen, Sheet, Skeleton } from '../../../components/v2';
import { toast } from '../../../components/v2/Toast';
import {
  disconnectSocialAccounts,
  getSocialConnectStatus,
  getSocialConnectUrl,
  type SocialConnectStatus,
} from '../../../lib/admin-api';
import { useAuth } from '../../../lib/auth';
import { confirmOwnAccounts, refreshSetupState } from '../../../lib/setup';
import { formatHandle, parseSocialAccount, type SocialAccountInfo } from '../../../lib/social-accounts';
import { color, radius, shadow, space, text } from '../../../theme/v2';

const PLATFORMS: { key: 'instagram' | 'tiktok'; label: string }[] = [
  { key: 'tiktok', label: 'TikTok' },
  { key: 'instagram', label: 'Instagram' },
];

// Upload-Post finishes the handshake a beat after the browser closes, so the
// screen re-checks a few times instead of asking the creator to pull to refresh.
const POLL_ATTEMPTS = 6;
const POLL_INTERVAL_MS = 1500;

/**
 * Instagram's consent page lives on www.instagram.com, which the Instagram app
 * claims as a universal link. SFSafariViewController (openBrowserAsync) honours
 * that claim, so the OAuth URL was being handed to the Instagram app, which
 * cannot render it and shows "Something went wrong". ASWebAuthenticationSession
 * keeps universal links inside the session, so the consent screen loads in the
 * browser where it belongs. TikTok never hit this because the TikTok app does
 * not claim its authorize path.
 */
const RETURN_URL = 'noni://social-connected';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function accountsOf(
  status: SocialConnectStatus | null,
): Record<'instagram' | 'tiktok', SocialAccountInfo> {
  const raw = status?.social_accounts ?? {};
  return {
    instagram: parseSocialAccount(raw.instagram),
    tiktok: parseSocialAccount(raw.tiktok),
  };
}

/** One platform: its badge and name, then the linked handle with a green check, or Not connected. */
function PlatformCard({ platform, label, info, loading, onHow }: { platform: 'instagram' | 'tiktok'; label: string; info: SocialAccountInfo; loading: boolean; onHow?: () => void }) {
  const done = info.connected;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 20, paddingHorizontal: 18, marginBottom: space.cardGap, borderRadius: 24, backgroundColor: color.card, ...shadow.card }}>
      <PlatformBadge platform={platform} size={56} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={{ fontSize: 20, lineHeight: 25, fontWeight: '800', letterSpacing: -0.3, color: color.ink }}>{label}</Text>
        {loading ? (
          <Skeleton w={110} h={14} r={7} style={{ marginBottom: 0, backgroundColor: color.grey1, boxShadow: 'none' }} />
        ) : done ? (
          <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '600', color: color.green }}>{info.handle ? formatHandle(info.handle) : 'Connected'}</Text>
        ) : onHow ? (
          <Press onPress={onHow} accessibilityRole="button" accessibilityLabel="Needs a professional account, how" hitSlop={8}>
            <Text style={{ fontSize: 15, fontWeight: '600', color: color.amber }}>Needs a professional account</Text>
          </Press>
        ) : (
          <Text style={{ fontSize: 15, fontWeight: '500', color: color.grey4 }}>Not connected</Text>
        )}
      </View>
      {!loading && done ? (
        <View style={{ width: 32, height: 32, borderRadius: radius.pill, backgroundColor: color.green, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="check" size={20} weight={700} color={color.white} />
        </View>
      ) : null}
    </View>
  );
}

export default function ConnectAccountsScreen() {
  const router = useRouter();
  const { profile } = useAuth();

  const [status, setStatus] = useState<SocialConnectStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const [howOpen, setHowOpen] = useState(false);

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
  const connectedCount = PLATFORMS.filter((p) => accounts[p.key].connected).length;
  const allConnected = connectedCount === PLATFORMS.length;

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
    // Only a link that just happened deserves the celebration; arriving here
    // already connected should not replay it.
    celebrated.current = true;
    if (attempted) setCelebrating(true);
  }, [allConnected, attempted, profile, accounts.tiktok.handle, accounts.instagram.handle]);

  const pollUntilLinked = useCallback(async () => {
    setChecking(true);
    try {
      for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt += 1) {
        const next = await load();
        if (!alive.current) return;
        const parsed = accountsOf(next);
        if (parsed.instagram.connected && parsed.tiktok.connected) return;
        await wait(POLL_INTERVAL_MS);
        if (!alive.current) return;
      }
    } finally {
      if (alive.current) setChecking(false);
    }
  }, [load]);

  const connect = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const url = await getSocialConnectUrl();
      setAttempted(true);
      await WebBrowser.openAuthSessionAsync(url, RETURN_URL);
      await pollUntilLinked();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'We could not open the link screen. Try again in a moment.');
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const disconnect = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await disconnectSocialAccounts();
      if (!alive.current) return;
      setUnlinkOpen(false);
      toast.success('Accounts unlinked');
      celebrated.current = false;
      setAttempted(false);
      setStatus({ profile: null, social_accounts: {} });
      if (profile !== null) {
        void refreshSetupState(profile.active_company_id, profile.id).catch(() => undefined);
      }
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'We could not unlink your accounts. Try again in a moment.');
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const finishCelebration = () => {
    setCelebrating(false);
    router.back();
  };

  const primaryLabel = busy ? 'Opening' : connectedCount === 1 ? 'Connect the other' : 'Connect';

  if (celebrating) {
    return (
      <DoneScreen title="Accounts connected!" onDone={finishCelebration}>
        <Text style={{ marginTop: 10, fontSize: 17, fontWeight: '600', color: color.grey4, textAlign: 'center' }}>
          {[accounts.tiktok.handle, accounts.instagram.handle].filter((h): h is string => !!h).map(formatHandle).join('  ·  ')}
        </Text>
      </DoneScreen>
    );
  }

  const footer = (
    <View style={{ flex: 1, gap: 4 }}>
      <View style={{ flexDirection: 'row' }}>
        {allConnected ? (
          <Button label="Done" onPress={() => router.back()} />
        ) : (
          <Button icon="link" label={primaryLabel} disabled={busy || checking} onPress={() => void connect()} />
        )}
      </View>
      {!allConnected && attempted && !checking ? <LinkButton label="Check again" onPress={() => void pollUntilLinked()} /> : null}
      {allConnected && !checking ? <LinkButton label="Unlink accounts" danger disabled={busy} onPress={() => setUnlinkOpen(true)} /> : null}
    </View>
  );

  return (
    <>
      <Screen back title="Connect accounts" footer={footer}>
        <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: space.screen }}>
          {PLATFORMS.map((platform) => (
            <PlatformCard
              key={platform.key}
              platform={platform.key}
              label={platform.label}
              info={accounts[platform.key]}
              loading={loading}
              onHow={platform.key === 'instagram' ? () => setHowOpen(true) : undefined}
            />
          ))}
          {checking ? <Notice tone="blue" icon="schedule" title="Checking your accounts" /> : null}
        </View>
      </Screen>

      <Sheet open={howOpen} onClose={() => setHowOpen(false)} title="Professional account" footer={<Button label="Got it" onPress={() => setHowOpen(false)} />}>
        <Text style={[text.body, { color: color.grey4 }]}>In Instagram open Settings, then Account type and tools, then Switch to professional account and pick Creator.</Text>
      </Sheet>

      <Sheet
        open={unlinkOpen}
        onClose={busy ? () => undefined : () => setUnlinkOpen(false)}
        title="Unlink your accounts?"
        footer={
          <>
            <Button variant="quiet" label="Keep linked" disabled={busy} onPress={() => setUnlinkOpen(false)} />
            <Button variant="ink" label={busy ? 'Unlinking' : 'Unlink'} disabled={busy} onPress={() => void disconnect()} />
          </>
        }
      >
        <Text style={[text.body, { color: color.grey4 }]}>Posts stop publishing until you connect again.</Text>
      </Sheet>
    </>
  );
}

function LinkButton({ label, onPress, danger, disabled }: { label: string; onPress: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{ alignSelf: 'center', minHeight: 40, justifyContent: 'center', paddingHorizontal: 16, opacity: disabled ? 0.4 : 1 }}
    >
      <Text style={[text.meta, { fontWeight: '700', color: danger ? color.pink : color.grey4 }]}>{label}</Text>
    </Press>
  );
}
