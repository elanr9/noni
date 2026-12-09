-- 252: a company's group link for creators (usenoni.app/j/<code>).
-- A manager drops one link in a group chat. Each person who opens it types
-- their name and email, which makes a normal creator invite (role creator,
-- via_link), so they join the company without applying: the same path as an
-- emailed invite. The link page then walks them through TestFlight, and its
-- last step opens noni://join/<invite token>, so the app can bind the invite
-- to whatever account they sign in with (an Apple relay address, another
-- Google account) through claim_link_invite.
-- The code is random and can be replaced (the old link stops working).

alter table public.companies add column if not exists creator_link_code text unique;
alter table public.company_invites add column if not exists via_link boolean not null default false;

create or replace function public.creator_link_new_code()
returns text
language sql
volatile
as $$
  select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + floor(random() * 31)::int, 1), '')
  from generate_series(1, 8);
$$;

-- The company's link code, made on first ask. p_reset replaces it.
-- Platform admins, the company admin and campaign managers of the company.
create or replace function public.company_creator_link(p_company_id uuid, p_reset boolean default false)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_try int := 0;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if not public.is_platform_admin() and not exists (
    select 1 from public.company_members m
    where m.company_id = p_company_id
      and m.profile_id = auth.uid()
      and m.removed_at is null
      and m.role in ('company_admin', 'campaign_manager')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select creator_link_code into v_code from public.companies where id = p_company_id;
  if v_code is not null and not p_reset then
    return v_code;
  end if;

  loop
    v_try := v_try + 1;
    v_code := public.creator_link_new_code();
    begin
      update public.companies set creator_link_code = v_code where id = p_company_id;
      exit;
    exception when unique_violation then
      if v_try > 5 then raise; end if;
    end;
  end loop;
  return v_code;
end;
$$;

revoke execute on function public.company_creator_link(uuid, boolean) from public, anon;
grant execute on function public.company_creator_link(uuid, boolean) to authenticated;

-- The signed in person opened noni://join/<token> from the link page: the
-- invite they made there is theirs, whatever email they signed in with.
-- Only link invites move; an emailed invite stays bound to its address.
-- Returns the company, or null when the token is not an open link invite.
create or replace function public.claim_link_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_invite public.company_invites;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select lower(coalesce(u.email, u.raw_user_meta_data ->> 'email', ''))
    into v_email
    from auth.users u
    where u.id = v_uid;
  if coalesce(v_email, '') = '' then
    return null;
  end if;

  select * into v_invite
  from public.company_invites i
  where i.token = p_token
    and i.via_link
    and i.role = 'creator'
    and i.accepted_at is null
    and i.expires_at > now()
  for update;
  if v_invite.id is null then
    return null;
  end if;

  if lower(v_invite.email) <> v_email then
    update public.company_invites set email = v_email where id = v_invite.id;
  end if;
  return v_invite.company_id;
end;
$$;

revoke execute on function public.claim_link_invite(text) from public, anon;
grant execute on function public.claim_link_invite(text) to authenticated;
