-- Reactions on the creator thread (the messages table), the way manager chats already have them
-- (manager_message_reactions, migration 064). Owner 2026-12-11: hold a message and react, in every chat.
-- Who may react is whoever may read the message: the check reads messages under the caller's own row rules.

create table if not exists public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, profile_id, emoji)
);

create index if not exists message_reactions_profile_id_idx on public.message_reactions (profile_id);

alter table public.message_reactions enable row level security;

drop policy if exists "react to messages I can read" on public.message_reactions;
create policy "react to messages I can read" on public.message_reactions
  for all to authenticated
  using (exists (select 1 from public.messages m where m.id = message_reactions.message_id))
  with check (
    profile_id = (select auth.uid())
    and exists (select 1 from public.messages m where m.id = message_reactions.message_id)
  );

grant select, insert, delete on public.message_reactions to authenticated;
