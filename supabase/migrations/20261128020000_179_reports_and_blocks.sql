-- 179: report content and block people (App Store guideline 1.2).
-- Anyone can report a message, a campaign listing or a creator profile, and
-- block the person or company behind it. Reports are written by the
-- report-content edge function (it checks the reporter can see the thing,
-- stores who wrote it and an excerpt, and emails the founders). Blocks are
-- the blocker's own rows: the app hides everything from a blocked person or
-- company for that user.

create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles(id) on delete set null,
  kind text not null check (kind in ('message', 'manager_message', 'marketplace_message', 'listing', 'creator')),
  target_id uuid not null,
  target_user_id uuid references public.profiles(id) on delete set null,
  company_id uuid references public.companies(id) on delete set null,
  reason text not null check (reason in ('spam', 'harassment', 'sexual', 'violence', 'other')),
  excerpt text,
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists content_reports_status_idx on public.content_reports (status, created_at desc);
create index if not exists content_reports_reporter_idx on public.content_reports (reporter_id, created_at desc);

alter table public.content_reports enable row level security;

drop policy if exists content_reports_select on public.content_reports;
create policy content_reports_select on public.content_reports
  for select to authenticated
  using (reporter_id = auth.uid() or public.is_platform_admin());

drop policy if exists content_reports_resolve on public.content_reports;
create policy content_reports_resolve on public.content_reports
  for update to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

create table if not exists public.user_blocks (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  blocked_user_id uuid references public.profiles(id) on delete cascade,
  blocked_company_id uuid references public.companies(id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((blocked_user_id is null) <> (blocked_company_id is null)),
  check (blocked_user_id is distinct from blocker_id)
);

create unique index if not exists user_blocks_user_key on public.user_blocks (blocker_id, blocked_user_id) where blocked_user_id is not null;
create unique index if not exists user_blocks_company_key on public.user_blocks (blocker_id, blocked_company_id) where blocked_company_id is not null;

alter table public.user_blocks enable row level security;

drop policy if exists user_blocks_select on public.user_blocks;
create policy user_blocks_select on public.user_blocks
  for select to authenticated
  using (blocker_id = auth.uid() or public.is_platform_admin());

drop policy if exists user_blocks_insert on public.user_blocks;
create policy user_blocks_insert on public.user_blocks
  for insert to authenticated
  with check (blocker_id = auth.uid());

drop policy if exists user_blocks_delete on public.user_blocks;
create policy user_blocks_delete on public.user_blocks
  for delete to authenticated
  using (blocker_id = auth.uid());

grant select, update on public.content_reports to authenticated;
grant select, insert, delete on public.user_blocks to authenticated;

-- The name shown in the blocker's Blocked list (kept here because a blocked
-- stranger's profile is not readable under RLS).
alter table public.user_blocks add column if not exists label text;
