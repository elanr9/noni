-- 253: Auto edit replies kept for the phone that asked.
-- The phone waits up to 90 s for an edit. When the creator leaves the app
-- meanwhile, iOS suspends it and the request dies, but the server finishes
-- (and the model is paid for). The server now keeps each reply under the
-- request id the phone sent, and the phone reads it back instead of failing.
-- Replies older than a day are removed by the next write.

create table if not exists public.auto_edit_replies (
  request_id uuid primary key,
  user_id uuid not null references auth.users on delete cascade,
  assignment_id uuid not null,
  reply jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists auto_edit_replies_created_idx on public.auto_edit_replies (created_at);

alter table public.auto_edit_replies enable row level security;

drop policy if exists "own auto edit replies" on public.auto_edit_replies;
create policy "own auto edit replies" on public.auto_edit_replies
  for select to authenticated
  using (user_id = (select auth.uid()));
