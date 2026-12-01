-- 195: Scout saved searches.
--
-- A company runs up to 3 searches a month and keeps each one, like saved
-- chats. A saved search is its first run (search_id null); "Find more" inside
-- it adds runs that point at it (search_id = that first run). title is the
-- short name in the list, written by the planner.

alter table public.scout_runs add column if not exists search_id uuid references public.scout_runs on delete cascade;
alter table public.scout_runs add column if not exists title text;

create index if not exists scout_runs_search_idx on public.scout_runs (search_id) where search_id is not null;

-- Every run before this was the same brief per company: fold them into the
-- company's first run so the list shows one saved search, not seven.
with first as (
  select distinct on (company_id, brief) id, company_id, brief
  from public.scout_runs
  order by company_id, brief, created_at
)
update public.scout_runs r
set search_id = f.id
from first f
where r.company_id = f.company_id and r.brief = f.brief and r.id <> f.id and r.search_id is null;

update public.scout_runs
set title = 'College soccer players'
where search_id is null and title is null and brief ilike 'college soccer players%';
