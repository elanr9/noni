-- 191: Add link runs on the server from start to finish.
--
-- A manager pastes a TikTok or Instagram post and leaves; the post is read,
-- then written, and a push says it is ready. One row per run. The row is
-- only ever touched by the reference-post function (service role), so there
-- are no policies: the app asks the function, never the table.

create table if not exists public.reference_posts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  url text not null,
  note text not null default '',
  -- reading: the post is being watched. writing: the new post is being written.
  status text not null default 'reading' check (status in ('reading', 'writing', 'ready', 'failed')),
  -- What brief-fill answers for this link, as the app reads it.
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists reference_posts_owner_idx on public.reference_posts (created_by, company_id, created_at desc);

alter table public.reference_posts enable row level security;
