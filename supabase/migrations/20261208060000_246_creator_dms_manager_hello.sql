-- 246: creators can message each other, and every campaign manager says hello
-- to a new creator in a private chat (owner, 2026-12-08).
--
-- 1. A creator may open a private chat with anyone on the same campaign. Until
--    now the other person had to be a campaign manager or company admin.
-- 2. campaign_creators(company): the other creators on a campaign, by name
--    only, for the "New message" list. company_roster carries phones and push
--    tokens, so creators are never given that; this returns id and name.
-- 3. When a creator joins a campaign, each campaign manager (up to three, the
--    longest there first) writes to them in their private chat: who they are,
--    and to message any time they need help. An ordinary message, like the
--    hello in the main chat (244). No push: pushes come from the app. Creators
--    already on a campaign get nothing.

drop policy if exists "members open private chats" on public.manager_chats;
create policy "members open private chats" on public.manager_chats
  for insert
  with check (
    kind = 'dm'
    and company_id = public.current_company_id()
    and ((select auth.uid()) = user_a or (select auth.uid()) = user_b)
    and exists (
      select 1 from public.company_members m
      where m.company_id = manager_chats.company_id
        and m.removed_at is null
        and m.profile_id = case when manager_chats.user_a = (select auth.uid()) then manager_chats.user_b else manager_chats.user_a end
    )
  );

create or replace function public.campaign_creators(p_company_id uuid)
returns table (id uuid, full_name text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.full_name
  from public.company_members m
  join public.profiles p on p.id = m.profile_id
  where m.company_id = p_company_id
    and m.removed_at is null
    and (m.role = 'creator' or m.can_create)
    and m.profile_id <> auth.uid()
    and public.is_member_of(p_company_id)
$$;

revoke all on function public.campaign_creators(uuid) from public;
grant execute on function public.campaign_creators(uuid) to authenticated;

create or replace function public.managers_greet_new_creator()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company text;
  v_creator text;
  v_chat uuid;
  v_a uuid;
  v_b uuid;
  r record;
begin
  -- Only someone who has just become a creator on this campaign.
  if new.role <> 'creator' or new.removed_at is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.role = 'creator' and old.removed_at is null then
    return new;
  end if;

  begin
    select nullif(btrim(coalesce(name, '')), '') into v_company from public.companies where id = new.company_id;
    select nullif(split_part(btrim(coalesce(full_name, '')), ' ', 1), '') into v_creator from public.profiles where id = new.profile_id;

    for r in
      select m.profile_id, split_part(btrim(p.full_name), ' ', 1) as first_name
      from public.company_members m
      join public.profiles p on p.id = m.profile_id
      where m.company_id = new.company_id
        and m.removed_at is null
        and m.role in ('campaign_manager', 'company_admin')
        and m.profile_id <> new.profile_id
        and nullif(btrim(coalesce(p.full_name, '')), '') is not null
      order by (m.role = 'campaign_manager') desc, m.created_at, m.profile_id
      limit 3
    loop
      v_a := least(r.profile_id, new.profile_id);
      v_b := greatest(r.profile_id, new.profile_id);

      select c.id into v_chat
      from public.manager_chats c
      where c.company_id = new.company_id and c.kind = 'dm' and c.user_a = v_a and c.user_b = v_b;
      if v_chat is null then
        insert into public.manager_chats (company_id, kind, user_a, user_b)
        values (new.company_id, 'dm', v_a, v_b)
        returning id into v_chat;
      end if;

      -- A chat the two already wrote in gets no hello.
      if not exists (select 1 from public.manager_messages g where g.chat_id = v_chat) then
        insert into public.manager_messages (company_id, chat_id, author_id, body)
        values (
          new.company_id,
          v_chat,
          r.profile_id,
          case when v_creator is null then 'Hey!' else 'Hey ' || v_creator || '!' end
            || ' I''m ' || r.first_name || ', one of the campaign managers'
            || coalesce(' for ' || v_company, '') || '.'
            || ' Message me here anytime you need help.'
        );
      end if;
    end loop;
  exception when others then
    -- Joining a campaign never fails because a hello could not be written.
    raise warning 'managers_greet_new_creator: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.managers_greet_new_creator() from public;

drop trigger if exists company_members_managers_greet_creator on public.company_members;
create trigger company_members_managers_greet_creator
  after insert or update of role, removed_at on public.company_members
  for each row execute function public.managers_greet_new_creator();
