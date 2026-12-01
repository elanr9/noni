-- 204. Campaign pushes say who and what, and My campaigns shows an application
-- a manager made to their own company.
--
-- 1. creator_campaigns hid an open application whenever the person was any
--    member of the company, so a company admin or campaign manager who applied
--    from the creator side saw "Applied" on Explore and nothing under
--    My campaigns. Same test as marketplace_feed (201): in means creates.
-- 2. The campaign pushes read like labels ("Elan applied" / "Accept or decline
--    in Market."). They now carry the full name, say what happened, and the
--    apply push opens that creator's application.

-- The name a company reads in a push: the profile name when it is a full name,
-- else the legal name on file, else whatever there is.
create or replace function public.creator_push_name(p_uid uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select nullif(trim(p.full_name), '') from public.profiles p where p.id = p_uid and trim(p.full_name) like '% %'),
    (select nullif(trim(coalesce(l.legal_first_name, '') || ' ' || coalesce(l.legal_last_name, '')), '')
       from public.creator_legal l where l.user_id = p_uid),
    (select nullif(trim(p.full_name), '') from public.profiles p where p.id = p_uid),
    'A creator');
$$;

create or replace function public.creator_push_pronoun(p_uid uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case (select lower(cp.gender) from public.creator_profiles cp where cp.user_id = p_uid)
    when 'male' then 'his' when 'female' then 'her' else 'their' end;
$$;

revoke all on function public.creator_push_name(uuid) from public, anon, authenticated;
revoke all on function public.creator_push_pronoun(uuid) from public, anon, authenticated;

-- Rewrites one piece of a live function in place. These functions have been
-- redefined by many migrations; swapping the exact text keeps everything else
-- as it runs today, and a missing piece stops the migration instead of passing quietly.
create function pg_temp.swap(p_fn text, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text;
begin
  select pg_get_functiondef(p.oid) into strict v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = p_fn;
  if position(p_new in v_def) > 0 and position(p_old in v_def) = 0 then
    return;
  end if;
  if position(p_old in v_def) = 0 then
    raise exception '204: % no longer holds %', p_fn, p_old;
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- 1. My campaigns --------------------------------------------------------------

select pg_temp.swap('creator_campaigns',
  $o$and m.profile_id = v_uid and m.removed_at is null$o$,
  $n$and m.profile_id = v_uid and m.removed_at is null
        and (m.role = 'creator' or m.can_create)$n$);

-- 2. Pushes ---------------------------------------------------------------------

-- A creator applied (to the managers): opens that creator's application.
select pg_temp.swap('apply_to_listing',
  $o$coalesce(v_profile.full_name, 'A creator') || ' applied',$o$,
  $n$public.creator_push_name(v_uid) || ' applied to your campaign!',$n$);
select pg_temp.swap('apply_to_listing',
  $o$'Accept or decline in Market.',$o$,
  $n$'Click here to view ' || public.creator_push_pronoun(v_uid) || ' application',$n$);
select pg_temp.swap('apply_to_listing',
  $o$'noni://manager/' || v_listing.company_id || '/market',$o$,
  $n$'noni://manager/' || v_listing.company_id || '/market/' || v_uid,$n$);

-- The company accepted (to the creator): the same words as the reminder.
select pg_temp.swap('decide_marketplace_application', $o$' accepted you',$o$, $n$' accepted you!',$n$);
select pg_temp.swap('decide_marketplace_application', $o$'Sign your agreement to start.',$o$, $n$'Sign your agreement, time to start earning!',$n$);
select pg_temp.swap('demo_accept_application', $o$' accepted you',$o$, $n$' accepted you!',$n$);
select pg_temp.swap('demo_accept_application', $o$'Sign your agreement to start.',$o$, $n$'Sign your agreement, time to start earning!',$n$);

-- The company invited (to the creator). A message the manager wrote still leads.
select pg_temp.swap('invite_creator_to_listing', $o$' wants you',$o$, $n$' invited you!',$n$);
select pg_temp.swap('invite_creator_to_listing',
  $o$'They invited you to ' || v_listing.title || '. Sign the agreement and you are in.'$o$,
  $n$'Sign your agreement, time to start earning!'$n$);

-- The creator signed (to the managers).
select pg_temp.swap('sign_creator_agreement',
  $o$coalesce(v_profile.full_name, 'A creator') || ' signed',$o$,
  $n$public.creator_push_name(v_uid) || ' signed ' || public.creator_push_pronoun(v_uid) || ' agreement!',$n$);
select pg_temp.swap('sign_creator_agreement',
  $o$'They start ' || to_char(v_start, 'FMMonth FMDD') || '.',$o$,
  $n$'Starting ' || to_char(v_start, 'FMMonth FMDD') || '. Click here to view ' || public.creator_push_pronoun(v_uid) || ' profile',$n$);

-- The company changed the campaign's terms before the creator signed.
select pg_temp.swap('save_marketplace_listing', $o$' changed the terms',$o$, $n$' updated your agreement!',$n$);
select pg_temp.swap('save_marketplace_listing', $o$'Sign your new agreement.'$o$, $n$'Click here to sign the new one'$n$);

drop function pg_temp.swap(text, text, text);
