-- 175: a creator who already has a Noni account accepts a company's invite
-- in the app.
-- Until now the app attached every pending invite by itself whenever it came
-- to the foreground (claim_pending_invite), so an existing creator was put
-- into a company without being asked. Now a creator invite to someone who
-- already has an account waits: they get a push (invite-campaign-manager) and
-- the app shows a sheet with the company and an Accept button. New accounts
-- and manager invites attach at once, as before.

create or replace function public.claim_pending_invite()
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_first record;
  v_invite record;
  v_profile public.profiles;
  v_new boolean;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select lower(coalesce(u.email, u.raw_user_meta_data ->> 'email', ''))
    into v_email
    from auth.users u
    where u.id = v_uid;

  select * into v_profile from public.profiles where id = v_uid;
  v_new := v_profile.id is null;

  select i.id, i.company_id, i.role into v_first
  from public.company_invites i
  where lower(i.email) = v_email
    and i.accepted_at is null
    and i.expires_at > now()
  order by i.created_at desc
  limit 1;

  if v_first.id is null then
    return v_profile;
  end if;

  if v_new then
    insert into public.profiles (id, active_company_id, role, full_name, onboarded)
    values (
      v_uid,
      v_first.company_id,
      v_first.role,
      null,
      v_first.role in ('campaign_manager', 'company_admin')
    );
  end if;

  for v_invite in
    select i.id
    from public.company_invites i
    where lower(i.email) = v_email
      and i.accepted_at is null
      and i.expires_at > now()
      -- Someone already on Noni says yes to a creator invite themselves.
      and (v_new or i.role <> 'creator')
    order by i.created_at desc
  loop
    perform public.apply_invite_membership(v_uid, v_invite.id);
  end loop;

  select * into v_profile from public.profiles where id = v_uid;
  return v_profile;
end;
$$;

-- The creator invites waiting for the signed-in person, newest first.
create or replace function public.my_pending_invites()
returns table (id uuid, company_id uuid, company_name text, logo_path text)
language sql
stable
security definer
set search_path = public
as $$
  select i.id, i.company_id, c.name, c.logo_path
  from public.company_invites i
  join public.companies c on c.id = i.company_id
  where i.role = 'creator'
    and i.accepted_at is null
    and i.expires_at > now()
    and lower(i.email) = (
      select lower(coalesce(u.email, u.raw_user_meta_data ->> 'email', ''))
      from auth.users u
      where u.id = auth.uid()
    )
    and exists (select 1 from public.profiles p where p.id = auth.uid())
  order by i.created_at desc;
$$;

revoke execute on function public.my_pending_invites() from public, anon;
grant execute on function public.my_pending_invites() to authenticated;

-- Accept (joins the company) or decline (the invite ends) one of them.
-- Returns the company on accept, null otherwise.
create or replace function public.answer_my_invite(p_invite_id uuid, p_accept boolean)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_company_id uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select m.company_id into v_company_id
  from public.my_pending_invites() m
  where m.id = p_invite_id;
  if v_company_id is null then
    raise exception 'This invite is no longer open';
  end if;

  if not p_accept then
    update public.company_invites set expires_at = now() where id = p_invite_id;
    return null;
  end if;

  if not public.apply_invite_membership(v_uid, p_invite_id) then
    raise exception 'This invite is no longer open';
  end if;
  return v_company_id;
end;
$$;

revoke execute on function public.answer_my_invite(uuid, boolean) from public, anon;
grant execute on function public.answer_my_invite(uuid, boolean) to authenticated;
