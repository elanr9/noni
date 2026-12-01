-- 199: Upload brief stops for a look at what was read.
--
-- A brief is read into what it says (the product, its rules word for word, its
-- facts, the posts it holds) before any post is made. A run now waits at
-- 'understood' for the manager to correct that, and is 'pitching' while the
-- posts are being found. brief_imports.plan holds { understanding, posts }.

alter table public.brief_imports drop constraint if exists brief_imports_status_check;
alter table public.brief_imports
  add constraint brief_imports_status_check check (status in ('reading', 'understood', 'pitching', 'listed', 'ready', 'failed'));
