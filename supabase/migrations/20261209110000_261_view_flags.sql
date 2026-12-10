-- 261. Fake view watch.
--
-- Views pay creators, so views that look bought are flagged to the company's
-- campaign managers and admins. poll-metrics judges a post's view history
-- after every reading (supabase/functions/poll-metrics/viewWatch.ts) and
-- files a flag here; a manager then settles it as real or fake.
--
-- A flag changes nothing about pay on its own: it is a notice to look.
--
--   view_flags            one row per flag; at most one open flag per post
--   raise_view_flag       service role: files the flag, returns who to tell
--   view_flags_feed       managers: the company's flags with the names to show
--   resolve_view_flag     managers: settle a flag as real or fake

create table if not exists public.view_flags (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  post_id uuid not null references public.posts (id) on delete cascade,
  assignment_id uuid references public.assignments (id) on delete set null,
  creator_id uuid references public.profiles (id) on delete set null,
  platform text,
  reason text not null check (reason in ('no_engagement', 'late_spike', 'far_above_usual')),
  -- What was seen when the flag was raised.
  views bigint not null,
  gained bigint not null,
  window_hours integer not null,
  engaged bigint not null default 0,
  likes bigint not null default 0,
  usual_views bigint,
  status text not null default 'open' check (status in ('open', 'real', 'fake')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null
);

create unique index if not exists view_flags_one_open_per_post
  on public.view_flags (post_id) where status = 'open';
create index if not exists view_flags_company_idx on public.view_flags (company_id, status, created_at desc);
create index if not exists view_flags_post_idx on public.view_flags (post_id, created_at desc);
create index if not exists view_flags_assignment_idx on public.view_flags (assignment_id);
create index if not exists view_flags_creator_idx on public.view_flags (creator_id);
create index if not exists view_flags_resolved_by_idx on public.view_flags (resolved_by);

alter table public.view_flags enable row level security;

-- Managers and admins of the company read its flags. Creators never see them.
drop policy if exists view_flags_read on public.view_flags;
create policy view_flags_read on public.view_flags for select to authenticated
  using ((select public.is_manager_of(company_id)));

revoke all on public.view_flags from anon;
revoke insert, update, delete on public.view_flags from authenticated;

-- Files a flag for a post. Returns null when the post already has an open
-- flag, was settled as fake, or cannot be tied to a company.
create or replace function public.raise_view_flag(
  p_post uuid,
  p_reason text,
  p_views bigint,
  p_gained bigint,
  p_window_hours integer,
  p_engaged bigint,
  p_likes bigint,
  p_usual bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post public.posts%rowtype;
  v_company uuid;
  v_creator uuid;
  v_id uuid;
begin
  select * into v_post from public.posts where id = p_post;
  if not found then
    return null;
  end if;

  if v_post.assignment_id is not null then
    select a.company_id, a.creator_id into v_company, v_creator
    from public.assignments a where a.id = v_post.assignment_id;
  else
    select t.company_id into v_company from public.content_tasks t where t.id = v_post.task_id;
    select s.creator_id into v_creator from public.submissions s where s.id = v_post.submission_id;
  end if;
  if v_company is null then
    return null;
  end if;

  if exists (select 1 from public.view_flags f where f.post_id = p_post and f.status in ('open', 'fake')) then
    return null;
  end if;

  insert into public.view_flags (
    company_id, post_id, assignment_id, creator_id, platform, reason,
    views, gained, window_hours, engaged, likes, usual_views)
  values (
    v_company, p_post, v_post.assignment_id, v_creator, v_post.platform, p_reason,
    p_views, p_gained, greatest(p_window_hours, 1), coalesce(p_engaged, 0), coalesce(p_likes, 0), p_usual)
  on conflict do nothing
  returning id into v_id;
  if v_id is null then
    return null;
  end if;

  return jsonb_build_object(
    'id', v_id,
    'company_id', v_company,
    'creator_id', v_creator,
    'assignment_id', v_post.assignment_id,
    'creator_name', case when v_creator is null then 'A creator' else public.creator_push_name(v_creator) end,
    'company_name', (select c.name from public.companies c where c.id = v_company),
    'demo', public.is_demo_company(v_company));
end;
$$;

revoke all on function public.raise_view_flag(uuid, text, bigint, bigint, integer, bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function public.raise_view_flag(uuid, text, bigint, bigint, integer, bigint, bigint, bigint) to service_role;

-- The company's flags, open first then newest, with what the screens show.
create or replace function public.view_flags_feed(p_company uuid, p_open_only boolean default true)
returns table (
  id uuid,
  post_id uuid,
  assignment_id uuid,
  creator_id uuid,
  creator_name text,
  post_title text,
  post_url text,
  platform text,
  reason text,
  views bigint,
  gained bigint,
  window_hours integer,
  engaged bigint,
  likes bigint,
  usual_views bigint,
  status text,
  created_at timestamptz,
  resolved_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select f.id, f.post_id, f.assignment_id, f.creator_id,
    coalesce(nullif(trim(pr.full_name), ''), 'Creator'),
    b.title,
    coalesce(p.post_url, a.post_url),
    f.platform, f.reason, f.views, f.gained, f.window_hours, f.engaged, f.likes, f.usual_views,
    f.status, f.created_at, f.resolved_at
  from public.view_flags f
  join public.posts p on p.id = f.post_id
  left join public.assignments a on a.id = f.assignment_id
  left join public.briefs b on b.id = a.brief_id
  left join public.profiles pr on pr.id = f.creator_id
  where f.company_id = p_company
    and public.is_manager_of(p_company)
    and (not p_open_only or f.status = 'open')
  order by (f.status = 'open') desc, f.created_at desc
  limit 100;
$$;

revoke all on function public.view_flags_feed(uuid, boolean) from public, anon;
grant execute on function public.view_flags_feed(uuid, boolean) to authenticated, service_role;

-- A manager settles a flag: 'real' clears it, 'fake' keeps it on record.
create or replace function public.resolve_view_flag(p_flag uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company uuid;
begin
  if p_status not in ('real', 'fake') then
    raise exception 'status must be real or fake';
  end if;
  select company_id into v_company from public.view_flags where id = p_flag;
  if v_company is null or not public.is_manager_of(v_company) then
    raise exception 'not allowed';
  end if;
  update public.view_flags
  set status = p_status, resolved_at = now(), resolved_by = auth.uid()
  where id = p_flag and status = 'open';
  -- The other managers' screens refetch.
  insert into public.company_activity (company_id, kind, bumped_at)
  values (v_company, 'view_flags', now())
  on conflict (company_id) do update set kind = excluded.kind, bumped_at = now();
end;
$$;

revoke all on function public.resolve_view_flag(uuid, text) from public, anon;
grant execute on function public.resolve_view_flag(uuid, text) to authenticated;
