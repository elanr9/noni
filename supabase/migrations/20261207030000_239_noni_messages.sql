-- 239: a thread between each creator and Noni. A creator's first time in the
-- app writes a welcome from Jake (noni_welcome); the creator answers in the
-- app, Noni answers from /ops/messages. A creator's message emails the
-- founders and a Noni answer pushes the creator (notify-lead).

create table public.noni_messages (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  from_noni boolean not null,
  author_id uuid references public.profiles(id) on delete set null,
  body text not null check (length(btrim(body)) between 1 and 4000),
  welcome boolean not null default false,
  created_at timestamptz not null default now()
);
create index noni_messages_thread on public.noni_messages (creator_id, created_at);
create index noni_messages_author on public.noni_messages (author_id);
create unique index noni_messages_one_welcome on public.noni_messages (creator_id) where welcome;

create table public.noni_message_reads (
  creator_id uuid primary key references public.profiles(id) on delete cascade,
  creator_read_at timestamptz,
  noni_read_at timestamptz
);

alter table public.noni_messages enable row level security;
alter table public.noni_message_reads enable row level security;

create policy noni_messages_read on public.noni_messages for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_platform_admin()));
create policy noni_messages_send on public.noni_messages for insert to authenticated
  with check (
    (creator_id = (select auth.uid()) and author_id = (select auth.uid()) and not from_noni and not welcome)
    or ((select public.is_platform_admin()) and from_noni and not welcome and author_id = (select auth.uid()))
  );
create policy noni_message_reads_read on public.noni_message_reads for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_platform_admin()));

-- The welcome, once per person. Called by the app when the creator side opens.
create or replace function public.noni_welcome()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  first text;
begin
  if me is null then return; end if;
  select nullif(split_part(btrim(coalesce(full_name, '')), ' ', 1), '') into first
    from profiles where id = me and role <> 'admin';
  if not found then return; end if;
  insert into noni_messages (creator_id, from_noni, body, welcome)
  values (
    me, true,
    'Hey' || coalesce(' ' || first, '') || ', I''m Jake the CEO of Noni! We''re excited to have you on, feel free to ask any questions here!',
    true
  )
  on conflict do nothing;
end;
$$;
revoke all on function public.noni_welcome() from public, anon;
grant execute on function public.noni_welcome() to authenticated;

-- The creator opened the thread.
create or replace function public.noni_mark_read()
returns void
language sql
security definer
set search_path = public
as $$
  insert into noni_message_reads (creator_id, creator_read_at)
  select auth.uid(), now() where auth.uid() is not null
  on conflict (creator_id) do update set creator_read_at = now();
$$;
revoke all on function public.noni_mark_read() from public, anon;
grant execute on function public.noni_mark_read() to authenticated;

create or replace function public.notify_noni_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.welcome then return new; end if;
  perform net.http_post(
    url := 'https://zdcmmzofnrdqbwexuqnm.supabase.co/functions/v1/notify-lead',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := jsonb_build_object('noni_message_id', new.id),
    timeout_milliseconds := 10000
  );
  return new;
exception when others then
  return new;
end;
$$;
create trigger noni_messages_notify after insert on public.noni_messages
  for each row execute function public.notify_noni_message();

alter publication supabase_realtime add table public.noni_messages;
