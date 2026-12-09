-- 245: every campaign has an Announcements chat (owner, 2026-12-08).
--
-- A company already has its main campaign chat (is_general), where everyone
-- on the campaign reads and writes. It now also has an Announcements chat:
-- everyone on the campaign reads it, and only the admin side writes in it
-- (company admins, campaign managers, platform admins). It is made with the
-- company, one per company, and cannot be renamed, changed or deleted from
-- the app, like the main chat.

alter table public.manager_chats
  add column if not exists is_announcements boolean not null default false;

create unique index if not exists manager_chats_announcements_unique
  on public.manager_chats (company_id) where is_announcements;

-- Everyone on the campaign is in it, the same as the main chat. The rest of
-- the function is as it was.
create or replace function public.can_access_manager_chat(p_chat_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (
    select 1
    from public.manager_chats c
    where c.id = p_chat_id
      and public.is_member_of(c.company_id)
      and (
        c.is_general
        or c.is_announcements
        or (
          c.kind = 'brief'
          and (
            public.is_manager_of(c.company_id)
            or exists (
              select 1 from public.assignments a
              where a.campaign_id = c.campaign_id
                and a.company_id = c.company_id
                and a.creator_id = auth.uid()
            )
          )
        )
        or (c.kind = 'dm' and auth.uid() in (c.user_a, c.user_b))
        or (
          c.kind = 'channel'
          and (
            (
              public.is_manager_of(c.company_id)
              and (
                public.member_role(c.company_id) = 'company_admin'
                or public.is_platform_admin()
                or c.created_by = auth.uid()
                or exists (
                  select 1 from public.manager_chat_members m
                  where m.chat_id = c.id and m.profile_id = auth.uid()
                )
              )
            )
            or (
              c.all_creators
              and (
                public.member_role(c.company_id) = 'creator'
                or exists (
                  select 1 from public.profiles p
                  where p.id = auth.uid() and p.can_create
                    and public.profile_in_company(p.id, c.company_id)
                )
              )
            )
          )
        )
      )
  )
$function$;

-- Who may write in a chat they can read: anyone, except in Announcements,
-- where only the admin side may.
create or replace function public.can_post_in_manager_chat(p_chat_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select not exists (
    select 1
    from public.manager_chats c
    where c.id = p_chat_id
      and c.is_announcements
      and not public.is_manager_of(c.company_id)
  )
$function$;

revoke all on function public.can_post_in_manager_chat(uuid) from public;
grant execute on function public.can_post_in_manager_chat(uuid) to authenticated;

drop policy if exists "announcements are written by managers" on public.manager_messages;
create policy "announcements are written by managers" on public.manager_messages
  as restrictive for insert
  with check (public.can_post_in_manager_chat(chat_id));

-- Nobody edits or removes the Announcements chat from the app.
drop policy if exists "no changes to announcements chat" on public.manager_chats;
create policy "no changes to announcements chat" on public.manager_chats
  as restrictive for update using (not is_announcements);

drop policy if exists "no deleting announcements chat" on public.manager_chats;
create policy "no deleting announcements chat" on public.manager_chats
  as restrictive for delete using (not is_announcements);

-- Every company that exists gets one. A channel a company already named
-- "announcements" becomes it (channel names are unique in a company).
update public.manager_chats
set is_announcements = true, all_creators = true
where kind = 'channel'
  and name = 'announcements'
  and not is_general
  and not exists (
    select 1 from public.manager_chats a
    where a.company_id = manager_chats.company_id and a.is_announcements
  );

insert into public.manager_chats (company_id, kind, name, all_creators, is_announcements)
select c.id, 'channel', 'announcements', true, true
from public.companies c
where not exists (
  select 1 from public.manager_chats a
  where a.company_id = c.id and a.is_announcements
);

-- Every new company starts with one.
create or replace function public.create_announcements_chat()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.manager_chats (company_id, kind, name, all_creators, is_announcements)
  values (new.id, 'channel', 'announcements', true, true)
  on conflict do nothing;
  return new;
end;
$$;

revoke all on function public.create_announcements_chat() from public;

drop trigger if exists companies_create_announcements_chat on public.companies;
create trigger companies_create_announcements_chat
  after insert on public.companies
  for each row execute function public.create_announcements_chat();
