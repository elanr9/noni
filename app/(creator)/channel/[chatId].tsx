import { useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { ChatThread, type ChatHeader } from '../../../components/shared/messages';
import { useAuth } from '../../../lib/auth';
import { companyLogoUrl } from '../../../lib/companies-api';
import { loadManagerChatHeader } from '../../../lib/chat-thread';

function param(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** A DM with one manager, or a company channel the creator was let into. */
export default function CreatorManagerChat() {
  const params = useLocalSearchParams<{ chatId: string }>();
  const chatId = param(params.chatId) ?? '';
  const router = useRouter();
  const { profile, activeCompany } = useAuth();
  const campaign = activeCompany?.name ?? null;
  const logo = companyLogoUrl(activeCompany?.logoPath);
  const companyId = profile?.active_company_id ?? null;
  const meId = profile?.id ?? null;
  const [header, setHeader] = useState<ChatHeader>({ name: 'Chat', meta: '' });
  const [channel, setChannel] = useState(false);
  // Announcements is read by creators and written by the campaign's managers.
  const [readOnly, setReadOnly] = useState(false);

  useEffect(() => {
    if (!companyId || !meId || !chatId) return;
    let live = true;
    void loadManagerChatHeader(companyId, meId, chatId)
      .then((h) => {
        if (!live || !h) return;
        setChannel(h.kind !== 'dm');
        setReadOnly(!!h.announcements);
        // The main campaign chat wears the campaign's name and logo.
        if (h.main) setHeader({ name: campaign ?? h.name, meta: h.meta, photo: logo, tone: 'blue' });
        else if (h.announcements) setHeader({ name: h.name, meta: campaign ?? h.meta, photo: logo, tone: 'blue' });
        else if (h.kind === 'dm') setHeader({ name: h.name, meta: h.meta, tone: 'pink' });
        // Every channel wears the campaign's logo.
        else setHeader({ name: h.name, meta: h.meta, photo: logo, tone: 'blue' });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [companyId, meId, chatId, campaign, logo]);

  if (!companyId || !meId || !chatId) return null;
  return (
    <ChatThread
      companyId={companyId}
      meId={meId}
      target={{ kind: 'manager', chatId }}
      header={header}
      onBack={() => router.back()}
      onOpenPost={(p) => router.push(p.creatorId === meId ? `/(creator)/posts/${p.assignmentId}` : `/(creator)/shared-post/${p.assignmentId}`)}
      showAuthors={channel}
      readOnly={readOnly}
    />
  );
}
