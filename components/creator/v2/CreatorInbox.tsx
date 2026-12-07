import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { useAuth } from '../../../lib/auth';
import { space } from '../../../theme/v2';
import { HomeHeader } from './HomeHeader';
import { companyLogoUrl } from '../../../lib/companies-api';
import { useCompany } from '../../../lib/company-context';
import { loadCreatorInbox, type CreatorInbox as CreatorInboxData } from '../../../lib/creator-inbox-api';
import { loadNoniInbox, NONI_CHAT, noniChatPhoto, type NoniInboxRow } from '../../../lib/noni-chat-api';
import { inCreatorFilter } from '../../shared';
import { InboxScreen, type InboxData, type InboxDm } from '../../shared/messages';
import { Screen } from '../../v2';
import { toast } from '../../v2/Toast';
import { LoadError } from './LoadError';

const POLL_MS = 20_000;
const NONI_PHOTO = noniChatPhoto();

/** Creator inbox: the thread with the team, DMs with each manager, channels. */
export function CreatorInbox() {
  const router = useRouter();
  const { profile } = useAuth();
  const { creatorCompanies, creatorFilter, enterCompany } = useCompany();
  const meId = profile?.id ?? null;
  const ids = creatorCompanies.map((c) => c.companyId).join(',');

  const [inbox, setInbox] = useState<{ companyId: string; name: string; logo: string | null; inbox: CreatorInboxData }[] | null>(null);
  const [noni, setNoni] = useState<NoniInboxRow | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const seq = useRef(0);
  const shown = useRef(false);
  const retry = useRef<() => void>(() => undefined);

  /** manual: a pull to refresh or Retry, which says when it fails; polls stay quiet. */
  const load = useCallback(async (manual = false) => {
    if (!meId) return;
    const mine = ++seq.current;
    try {
      const [next, jake] = await Promise.all([
        Promise.all(creatorCompanies.map(async (c) => ({ companyId: c.companyId, name: c.name, logo: companyLogoUrl(c.logoPath), inbox: await loadCreatorInbox(c.companyId, meId) }))),
        loadNoniInbox(meId).catch(() => null),
      ]);
      if (mine === seq.current) {
        setInbox(next);
        if (jake) setNoni(jake);
        setFailed(false);
        shown.current = true;
      }
    } catch {
      if (mine !== seq.current) return;
      if (!shown.current) setFailed(true);
      else if (manual) toast.error('Could not refresh messages', { label: 'Retry', onPress: () => retry.current() });
    } finally {
      setRefreshing(false);
      setRetrying(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, meId]);

  useEffect(() => {
    retry.current = () => void load(true);
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      void load();
      const timer = setInterval(() => void load(), POLL_MS);
      return () => clearInterval(timer);
    }, [load]),
  );

  const data = useMemo<InboxData | null>(() => {
    if (!inbox) return null;
    const shown = inbox.filter((x) => inCreatorFilter(creatorFilter, x.companyId));
    // Ids carry the company so a tap can point the app at it first.
    const dms: InboxDm[] = shown.flatMap(({ companyId, name, logo, inbox: box }) => [
      // The team thread wears the company's logo.
      { id: `team:${companyId}`, kind: 'team' as const, name: `${name} team`, photo: logo, tone: 'blue' as const, online: false, last: box.team.preview, lastAt: box.team.lastMessageAt, unread: box.team.unread },
      ...box.dms.map((d): InboxDm => ({ id: `dm:${companyId}:${d.chatId}`, kind: 'team', name: d.name, photo: null, tone: 'pink', online: false, last: d.preview, lastAt: d.lastMessageAt, unread: d.unread })),
    ]);
    // The thread with Noni belongs to no campaign: it shows under every one, and before the first.
    if (noni?.lastMessageAt) dms.push({ id: 'noni', kind: 'team', name: NONI_CHAT.name, photo: NONI_PHOTO, tone: 'blue', online: false, last: noni.preview, lastAt: noni.lastMessageAt, unread: noni.unread });
    return {
      review: null,
      dms: dms.sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? '')),
      channels: shown.flatMap(({ companyId, inbox: box }) =>
        box.channels.map((c) => ({ id: `${companyId}:${c.chatId}`, name: c.isGeneral ? '#general' : `#${c.name}`, last: c.preview, lastAt: c.lastMessageAt, unread: c.unread })),
      ),
    };
  }, [inbox, creatorFilter, noni]);

  if (failed && !inbox) {
    return (
      <Screen tabRoot>
        <View style={{ paddingHorizontal: space.screen }}>
          <HomeHeader />
          <View style={{ height: 12 }} />
          <LoadError
            title="Could not load messages"
            retrying={retrying}
            onRetry={() => {
              setRetrying(true);
              void load(true);
            }}
          />
        </View>
      </Screen>
    );
  }

  return (
    <InboxScreen
      data={data}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void load(true);
      }}
      onOpenDm={async (d) => {
        if (d.id === 'noni') {
          router.push('/(creator)/noni-chat');
          return;
        }
        const [kind, companyId, chatId] = d.id.split(':');
        await enterCompany(companyId);
        if (kind === 'team') router.push('/(creator)/chat');
        else router.push({ pathname: '/(creator)/channel/[chatId]', params: { chatId } });
      }}
      onOpenChannel={async (c) => {
        const [companyId, chatId] = c.id.split(':');
        await enterCompany(companyId);
        router.push({ pathname: '/(creator)/channel/[chatId]', params: { chatId } });
      }}
      untitled
      top={
        <View style={{ paddingBottom: 12 }}>
          <HomeHeader />
        </View>
      }
    />
  );
}
