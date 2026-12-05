-- 223: a creator's own day, and the manager push for a creator gone quiet.
--
-- 1. profiles.timezone: the phone's IANA zone, saved by the app. The post
--    reminders fire at the creator's own 11, 18 and 21, and "today" is their
--    day, where before everything ran on Eastern time.
-- 2. company_creator_timezones(): a manager reads the zones of the creators in
--    their company, so the rings on Posts > Progress use each creator's day.
-- 3. creator_reminders gains kind 'creator_quiet' (manager push when a creator
--    has sent nothing for 2, 4 or 7 days).

alter table public.profiles add column if not exists timezone text;

comment on column public.profiles.timezone is
  'IANA time zone of the person''s phone (America/Chicago), saved by the app. Null until the app has opened once.';

create or replace function public.company_creator_timezones(p_company_id uuid)
returns table (creator_id uuid, timezone text)
language sql
stable
security definer
set search_path = public
as $$
  select m.profile_id, p.timezone
  from public.company_members m
  join public.profiles p on p.id = m.profile_id
  where m.company_id = p_company_id
    and m.removed_at is null
    and p.timezone is not null
    and public.is_member_of(p_company_id);
$$;

revoke all on function public.company_creator_timezones(uuid) from public, anon;
grant execute on function public.company_creator_timezones(uuid) to authenticated;

alter table public.creator_reminders drop constraint if exists creator_reminders_kind_check;
alter table public.creator_reminders
  add constraint creator_reminders_kind_check
  check (kind in (
    'due_today',
    'overdue',
    'creator_behind',
    'creator_quiet',
    'account_warmup',
    'slot_0',
    'slot_1',
    'slot_2',
    'afternoon_nudge',
    'posts_ready',
    'daily_posts',
    'daily_posts_evening',
    'daily_posts_last',
    'fix_post',
    'sign_agreement',
    'stay_active'
  ));
