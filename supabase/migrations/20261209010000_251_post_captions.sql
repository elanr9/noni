-- 251: every post caption Noni writes is kept, per brief, so no creator is
-- ever given words another post of that brief already got (owner, 2026-12-09).
-- post-caption reads a brief's captions before it writes, gives the model all
-- of them to stay clear of, and records the new one here. norm is the caption's
-- own words (hashtags off, lowercase, punctuation and spacing gone); the unique
-- key turns away the same words twice for one brief, even from two calls at once.
-- brief_key is the library brief many creators share, else the post's own brief.
-- Only the service role (post-caption) reads and writes it.
create table if not exists public.post_captions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  brief_key text not null,
  assignment_id uuid references public.assignments(id) on delete set null,
  creator_id uuid references public.profiles(id) on delete set null,
  caption text not null,
  norm text not null,
  created_at timestamptz not null default now(),
  constraint post_captions_brief_norm unique (company_id, brief_key, norm)
);

create index if not exists post_captions_brief_idx on public.post_captions (company_id, brief_key, created_at desc);

alter table public.post_captions enable row level security;
revoke all on public.post_captions from anon, authenticated;

-- The captions posts carry today are the first ones given.
insert into public.post_captions (company_id, brief_key, assignment_id, creator_id, caption, norm, created_at)
select a.company_id,
       coalesce(a.library_brief_id::text, a.brief_id::text, a.id::text),
       a.id,
       a.creator_id,
       a.caption,
       trim(regexp_replace(lower(regexp_replace(a.caption, '#[[:alnum:]_]+', ' ', 'g')), '[^[:alnum:]]+', ' ', 'g')),
       a.created_at
from public.assignments a
where a.caption is not null
  and trim(regexp_replace(lower(regexp_replace(a.caption, '#[[:alnum:]_]+', ' ', 'g')), '[^[:alnum:]]+', ' ', 'g')) <> ''
on conflict (company_id, brief_key, norm) do nothing;
