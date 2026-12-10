-- 269: Scout in the app (owner 2026-12-10).
--
-- Campaign managers can already read their company's Scout rows
-- (scout_creators_read). The app now also marks a creator sent or skipped and
-- keeps a message the manager changed, and it keeps the manager's own phone
-- and title for the first message. Rows are never written directly: these two
-- functions check who is asking.

create or replace function public.scout_update_creator(p_id uuid, p_status text default null, p_dm text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.scout_creators;
  v_ok  boolean;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  select * into v_row from public.scout_creators where id = p_id;
  if not found then
    raise exception 'Creator not found';
  end if;
  if not (public.is_platform_admin() or (v_row.company_id = public.current_company_id() and public.is_campaign_manager())) then
    raise exception 'You cannot use Scout here' using errcode = '42501';
  end if;

  if p_status is not null and p_status <> v_row.status then
    -- The same moves the website allows. Accepting someone who applied stays on the website.
    v_ok := case v_row.status
      when 'match'     then p_status in ('contacted', 'skipped')
      when 'skipped'   then p_status = 'match'
      when 'contacted' then p_status in ('replied', 'passed', 'match')
      when 'replied'   then p_status in ('passed', 'contacted')
      when 'passed'    then p_status = 'match'
      when 'applied'   then p_status = 'passed'
      else false
    end;
    if not v_ok then
      raise exception 'That move is not allowed';
    end if;
    update public.scout_creators
       set status = p_status,
           contacted_at = case when p_status = 'contacted' and v_row.status = 'match' then now() else contacted_at end,
           replied_at = case when p_status = 'replied' then now() else replied_at end,
           updated_at = now()
     where id = p_id;
  end if;

  if p_dm is not null then
    update public.scout_creators set dm = left(btrim(p_dm), 1200), updated_at = now() where id = p_id;
  end if;
end;
$$;

revoke all on function public.scout_update_creator(uuid, text, text) from public, anon;
grant execute on function public.scout_update_creator(uuid, text, text) to authenticated, service_role;

-- The number creators text back, and the sender's title when they want one in
-- the message ("the CEO at"). Kept on the manager's own profile.
create or replace function public.scout_save_sender(p_phone text, p_title text default '')
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  if length(v_digits) < 10 or length(v_digits) > 15 then
    raise exception 'Enter your phone number';
  end if;
  update public.profiles
     set phone = case when length(v_digits) = 10 then '+1' || v_digits else '+' || v_digits end,
         onboarding_answers = coalesce(onboarding_answers, '{}'::jsonb) || jsonb_build_object('scout_title', left(btrim(coalesce(p_title, '')), 40))
   where id = auth.uid();
end;
$$;

revoke all on function public.scout_save_sender(text, text) from public, anon;
grant execute on function public.scout_save_sender(text, text) to authenticated, service_role;
