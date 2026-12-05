-- Sign ups, trials and sales only count from the day a company's first post
-- goes live. Before that the numbers are the company's ordinary business, not
-- anything Noni brought in, and they read as made up on an empty dashboard.
--
-- One gate for every writer (sync-conversions for Stripe, refresh_signups for
-- the company's Supabase and track-signup): a row for a day before the first
-- post is never stored. The connections themselves are untouched.

create or replace function public.company_posting_start(p_company uuid)
returns date
language sql
stable
security definer
set search_path = public
as $$
  select min((p.posted_at at time zone 'utc')::date)
  from public.posts p
  join public.assignments a on a.id = p.assignment_id
  where a.company_id = p_company
    and p.posted_at is not null;
$$;

revoke all on function public.company_posting_start(uuid) from public, anon, authenticated;
grant execute on function public.company_posting_start(uuid) to service_role;

create or replace function public.conversion_daily_from_first_post()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_start date := public.company_posting_start(new.company_id);
begin
  if v_start is null or new.day < v_start then
    return null;
  end if;
  return new;
end;
$$;

drop trigger if exists conversion_daily_from_first_post on public.conversion_daily;
create trigger conversion_daily_from_first_post
  before insert on public.conversion_daily
  for each row execute function public.conversion_daily_from_first_post();

-- What was pulled before any post went live.
delete from public.conversion_daily d
where public.company_posting_start(d.company_id) is null
   or d.day < public.company_posting_start(d.company_id);
