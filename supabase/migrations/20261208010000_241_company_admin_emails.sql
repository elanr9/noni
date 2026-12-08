-- 241. Company admins get an email when a creator applies to their campaign,
-- and when a creator they invited by email makes their account and joins.
--
-- Both are triggers that hand the facts to the notify-company function through
-- pg_net (sent after the transaction commits), the same way a new lead reaches
-- notify-lead. Demo companies send nothing. An email must never fail the
-- action it reports.

create or replace function public.notify_company_admins(p_kind text, p_company_id uuid, p_creator_id uuid, p_name text, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_demo_company(p_company_id) then
    return;
  end if;
  perform net.http_post(
    url := 'https://zdcmmzofnrdqbwexuqnm.supabase.co/functions/v1/notify-company',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := jsonb_build_object(
      'kind', p_kind, 'company_id', p_company_id, 'creator_id', p_creator_id, 'name', p_name, 'note', p_note),
    timeout_milliseconds := 10000
  );
exception when others then
  raise warning 'notify_company_admins: %', sqlerrm;
end;
$$;

revoke all on function public.notify_company_admins(text, uuid, uuid, text, text) from public, anon, authenticated;

-- A creator applied (not an invite the company sent, which it already knows about).
create or replace function public.email_admins_application()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'applied' and (tg_op = 'INSERT' or old.status is distinct from 'applied') then
    perform public.notify_company_admins(
      'applied', new.company_id, new.creator_id, public.creator_push_name(new.creator_id), new.note);
  end if;
  return new;
end;
$$;

drop trigger if exists marketplace_applications_email_admins on public.marketplace_applications;
create trigger marketplace_applications_email_admins
  after insert or update of status on public.marketplace_applications
  for each row execute function public.email_admins_application();

-- An invited creator joined: their email invite was accepted.
create or replace function public.email_admins_invite_joined()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
begin
  if new.role = 'creator' and old.accepted_at is null and new.accepted_at is not null then
    select u.id into v_uid
    from auth.users u
    where lower(coalesce(u.email, u.raw_user_meta_data ->> 'email', '')) = lower(new.email)
    limit 1;
    perform public.notify_company_admins(
      'joined', new.company_id, v_uid,
      case when v_uid is not null then public.creator_push_name(v_uid)
           else coalesce(nullif(trim(new.invited_name), ''), 'A creator') end,
      null);
  end if;
  return new;
end;
$$;

drop trigger if exists company_invites_email_admins on public.company_invites;
create trigger company_invites_email_admins
  after update of accepted_at on public.company_invites
  for each row execute function public.email_admins_invite_joined();

revoke all on function public.email_admins_application() from public, anon, authenticated;
revoke all on function public.email_admins_invite_joined() from public, anon, authenticated;
