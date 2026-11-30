-- 192: Upload brief runs on the server from start to finish.
--
-- A manager uploads a brief and leaves; the posts are listed and written and
-- a push says they are ready. brief_imports gains where the run stands (null
-- for uploads made the old way, which the caller drives). brief_import_posts
-- holds each post of a run and what was written for it. Both are only ever
-- touched by the brief-import function (service role).

alter table public.brief_imports
  add column if not exists status text check (status in ('reading', 'listed', 'ready', 'failed')),
  add column if not exists error text,
  add column if not exists name text,
  add column if not exists skipped jsonb not null default '[]'::jsonb,
  add column if not exists done_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

create table if not exists public.brief_import_posts (
  import_id uuid not null references public.brief_imports(id) on delete cascade,
  index integer not null,
  -- The post as it was listed (ImportPost in _shared/ai/briefImport.ts).
  post jsonb not null,
  status text not null default 'queued' check (status in ('queued', 'writing', 'done', 'failed')),
  -- What brief-fill's guided mode answers, as the app reads it.
  result jsonb,
  updated_at timestamptz not null default now(),
  primary key (import_id, index)
);

alter table public.brief_import_posts enable row level security;
