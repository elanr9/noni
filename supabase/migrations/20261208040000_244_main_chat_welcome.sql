-- 244: the main campaign chat welcomes each creator (owner, 2026-12-08).
--
-- A company's General chat is now its main campaign chat: everyone on the
-- campaign is in it from the moment they are added (can_access_manager_chat
-- already lets every member in, so nothing is inserted to place them), and
-- the app shows it under the company's name with the company's logo.
--
-- When a creator joins, a campaign manager says hello to them there: who they
-- are, who else runs the campaign, and that help is one message away, in the
-- chat or in private. One message per creator, written as the manager who
-- has been on the campaign longest; the other managers are named in it. The
-- message is an ordinary chat message, so it can be read, answered and
-- reacted to like any other. No push is sent: pushes come from the app.
--
-- Creators already on a campaign get nothing: this only fires from now on.

create or replace function public.welcome_creator_to_main_chat()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_chat uuid;
  v_company text;
  v_creator text;
  v_author uuid;
  v_me text;
  v_others text[];
  v_with text;
  v_body text;
begin
  -- Only someone who has just become a creator on this campaign.
  if new.role <> 'creator' or new.removed_at is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.role = 'creator' and old.removed_at is null then
    return new;
  end if;

  begin
    select c.id into v_chat
    from public.manager_chats c
    where c.company_id = new.company_id and c.is_general
    limit 1;
    if v_chat is null then
      return new;
    end if;

    -- The managers on the campaign, longest there first. Campaign managers come before company admins.
    select
      (array_agg(m.profile_id order by (m.role = 'campaign_manager') desc, m.created_at, m.profile_id))[1],
      (array_agg(split_part(btrim(p.full_name), ' ', 1) order by (m.role = 'campaign_manager') desc, m.created_at, m.profile_id))[1],
      (array_agg(split_part(btrim(p.full_name), ' ', 1) order by (m.role = 'campaign_manager') desc, m.created_at, m.profile_id))[2:4]
    into v_author, v_me, v_others
    from public.company_members m
    join public.profiles p on p.id = m.profile_id
    where m.company_id = new.company_id
      and m.removed_at is null
      and m.role in ('campaign_manager', 'company_admin')
      and m.profile_id <> new.profile_id
      and nullif(btrim(coalesce(p.full_name, '')), '') is not null;
    if v_author is null then
      return new;
    end if;

    select nullif(btrim(coalesce(name, '')), '') into v_company from public.companies where id = new.company_id;
    select nullif(split_part(btrim(coalesce(full_name, '')), ' ', 1), '') into v_creator from public.profiles where id = new.profile_id;

    v_others := coalesce(v_others, '{}');
    v_with := case coalesce(array_length(v_others, 1), 0)
      when 0 then null
      when 1 then v_others[1]
      when 2 then v_others[1] || ' and ' || v_others[2]
      else v_others[1] || ', ' || v_others[2] || ' and ' || v_others[3]
    end;

    v_body :=
      case when v_creator is null then 'Welcome.' else 'Welcome, ' || v_creator || '.' end
      || ' I''m ' || v_me
      || case
           when v_with is null then ', the campaign manager' || coalesce(' for ' || v_company, '') || '.'
           else ' and I run' || coalesce(' the ' || v_company, ' this') || ' campaign with ' || v_with || '.'
         end
      || case
           when v_with is null then ' Ask anything here, or message me privately and I''ll help.'
           else ' Ask anything here, or message any of us privately and we''ll help.'
         end;

    insert into public.manager_messages (company_id, chat_id, author_id, body)
    values (new.company_id, v_chat, v_author, v_body);
  exception when others then
    -- Joining a campaign never fails because the hello could not be written.
    raise warning 'welcome_creator_to_main_chat: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.welcome_creator_to_main_chat() from public;

drop trigger if exists company_members_welcome_creator on public.company_members;
create trigger company_members_welcome_creator
  after insert or update of role, removed_at on public.company_members
  for each row execute function public.welcome_creator_to_main_chat();
