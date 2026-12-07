import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';

import { ChatScreen, type ChatRow } from '../../components/shared/messages/ChatScreen';
import { useAuth } from '../../lib/auth';
import { useCampaignAttention } from '../../lib/campaign-attention';
import type { ChatMessage } from '../../lib/chat-thread';
import { loadNoniThread, markNoniRead, NONI_CHAT, noniChatPhoto, sendNoniMessage, subscribeNoniThread } from '../../lib/noni-chat-api';

const POLL_MS = 15_000;
const PHOTO = noniChatPhoto();

/** The creator's thread with Noni: Jake's welcome, and questions answered by the Noni team. */
export default function NoniChat() {
  const router = useRouter();
  const { profile } = useAuth();
  const meId = profile?.id ?? null;
  const [messages, setMessages] = useState<ChatRow[] | null>(null);
  const [error, setError] = useState(false);
  const local = useRef<ChatRow[]>([]);
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!meId) return;
    const mine = ++seq.current;
    try {
      const rows = await loadNoniThread(meId);
      if (mine !== seq.current) return;
      setMessages([...rows, ...local.current.filter((p) => p.pending || p.failed)]);
      setError(false);
      await markNoniRead().catch(() => undefined);
      useCampaignAttention.setState({ noni: 0 });
    } catch {
      if (mine === seq.current) setError(true);
    }
  }, [meId]);

  useFocusEffect(
    useCallback(() => {
      if (!meId) return;
      void load();
      const timer = setInterval(() => void load(), POLL_MS);
      const unsubscribe = subscribeNoniThread(meId, () => void load());
      return () => {
        clearInterval(timer);
        unsubscribe();
      };
    }, [load, meId]),
  );

  useEffect(() => {
    local.current = messages ?? [];
  }, [messages]);

  const send = async (body: string, retryId?: string) => {
    if (!meId) return;
    const id = retryId ?? `local:${Date.now()}`;
    const row: ChatRow = { id, authorId: meId, authorName: 'You', mine: true, text: body, at: new Date().toISOString(), media: null, post: null, eventLabel: null, pending: true };
    setMessages((m) => [...(m ?? []).filter((x) => x.id !== id), row]);
    try {
      await sendNoniMessage(meId, body);
      setMessages((m) => (m ?? []).filter((x) => x.id !== id));
      await load();
    } catch {
      setMessages((m) => (m ?? []).map((x) => (x.id === id ? { ...x, pending: false, failed: true } : x)));
    }
  };

  if (!meId) return null;
  return (
    <ChatScreen
      header={{ name: NONI_CHAT.name, meta: NONI_CHAT.meta, photo: PHOTO, tone: 'blue' }}
      messages={messages}
      error={error && messages === null}
      onReload={() => void load()}
      onBack={() => router.back()}
      onSend={(body) => void send(body)}
      onRetry={(m: ChatMessage) => void send(m.text, m.id)}
    />
  );
}
