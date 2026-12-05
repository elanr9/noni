-- 233: a brand new person invited as a creator goes through the Get Started
-- chat like every other creator.
-- Until now signing in with an invited email made their profile on the spot
-- (onboarded = false), which sent the app to the old pre-chat onboarding
-- screens. Now a creator invite alone makes no profile at sign in: the app
-- sees someone new and opens the chat. When the chat finishes
-- (approve_application) their profile is made and the waiting creator invites
-- attach, so they land in the company that invited them.
-- Manager invites are unchanged: the profile is made at sign in, onboarded.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_first record;
  v_invite record;
begin
  v_email := lower(coalesce(
    new.email,
    new.raw_user_meta_data ->> 'email',
    ''
  ));

  -- Only a manager invite makes the profile here.
  select i.id, i.company_id, i.role into v_first
  from public.company_invites i
  where lower(i.email) = v_email
    and i.accepted_at is null
    and i.expires_at > now()
    and i.role <> 'creator'
  order by i.created_at desc
  limit 1;

  if v_first.id is null then
    return new;
  end if;

  insert into public.profiles (id, active_company_id, role, full_name, onboarded)
  values (
    new.id,
    v_first.company_id,
    v_first.role,
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''),
    v_first.role in ('campaign_manager', 'company_admin')
  )
  on conflict (id) do nothing;

  for v_invite in
    select i.id
    from public.company_invites i
    where lower(i.email) = v_email
      and i.accepted_at is null
      and i.expires_at > now()
    order by i.created_at desc
  loop
    perform public.apply_invite_membership(new.id, v_invite.id);
  end loop;

  return new;
end;
$$;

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
    -- Someone with no account and only a creator invite does the chat first.
    and (not v_new or i.role <> 'creator')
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

create or replace function public.approve_application(p_id uuid, p_note text default null)
returns public.applications
language plpgsql
security definer
set search_path = public
as $$
declare
  v_app public.applications;
  v_a jsonb;
  v_company_id uuid;
  v_profile public.profiles;
  v_name text;
  v_runs text;
  v_email text;
  v_invite record;
begin
  if not public.is_platform_admin() and auth.uid() is not null then
    raise exception 'platform admin only' using errcode = '42501';
  end if;

  select * into v_app from public.applications where id = p_id for update;
  if v_app.id is null then
    raise exception 'application not found';
  end if;
  if v_app.status = 'approved' then
    return v_app;
  end if;
  if v_app.status = 'draft' then
    raise exception 'application is not finished yet';
  end if;

  v_a := v_app.answers;
  select * into v_profile from public.profiles where id = v_app.user_id;

  if v_app.kind = 'company' then
    v_name := coalesce(nullif(trim(v_a ->> 'company_name'), ''), 'New company');
    v_runs := v_a ->> 'runs_campaigns';
    insert into public.companies (
      name, slug, website, intake, admin_role, manager_count, self_is_manager, onboarded_at
    ) values (
      v_name,
      public.unique_company_slug(v_name),
      nullif(trim(v_a ->> 'website'), ''),
      jsonb_strip_nulls(jsonb_build_object(
        'goal', v_a ->> 'goal',
        'platforms', v_a -> 'platforms',
        'creators_wanted', v_a ->> 'creators_wanted',
        'monthly_budget', v_a ->> 'monthly_budget',
        'launch', v_a ->> 'launch',
        'campaigns_run_by', v_runs,
        'source', 'application'
      )),
      v_a ->> 'role',
      case when v_runs = 'noni' then 0 else 1 end,
      coalesce(v_runs, 'me') = 'me',
      now()
    )
    returning id into v_company_id;

    if v_profile.id is null then
      -- profiles_ensure_membership adds the company_admin membership.
      insert into public.profiles (id, active_company_id, role, full_name, onboarded)
      values (v_app.user_id, v_company_id, 'company_admin', nullif(trim(v_app.full_name), ''), true);
    else
      insert into public.company_members (company_id, profile_id, role, permissions)
      values (v_company_id, v_app.user_id, 'company_admin', public.full_member_permissions())
      on conflict (company_id, profile_id) do update
        set role = 'company_admin', removed_at = null, permissions = public.full_member_permissions();
      if v_profile.role <> 'admin' then
        update public.profiles
          set active_company_id = v_company_id, role = 'company_admin', onboarded = true
          where id = v_app.user_id;
      end if;
    end if;
  else
    if v_profile.id is null then
      insert into public.profiles (id, active_company_id, role, full_name, onboarded)
      values (v_app.user_id, null, 'creator', nullif(trim(v_app.full_name), ''), true);

      -- The companies that invited this email before they had an account.
      select lower(coalesce(u.email, u.raw_user_meta_data ->> 'email', ''))
        into v_email
        from auth.users u
        where u.id = v_app.user_id;
      if coalesce(v_email, '') <> '' then
        for v_invite in
          select i.id
          from public.company_invites i
          where lower(i.email) = v_email
            and i.role = 'creator'
            and i.accepted_at is null
            and i.expires_at > now()
          order by i.created_at desc
        loop
          perform public.apply_invite_membership(v_app.user_id, v_invite.id);
        end loop;
      end if;
    elsif v_profile.role = 'creator' and not v_profile.onboarded then
      -- A creator profile made before the chat: the chat finishes it, under the name they gave.
      update public.profiles
        set onboarded = true,
            full_name = coalesce(nullif(trim(v_app.full_name), ''), full_name)
        where id = v_app.user_id;
    end if;
  end if;

  update public.applications
    set status = 'approved',
        decided_at = now(),
        decided_by = auth.uid(),
        decision_note = p_note,
        company_id = v_company_id,
        updated_at = now()
    where id = p_id
    returning * into v_app;
  return v_app;
end;
$$;
