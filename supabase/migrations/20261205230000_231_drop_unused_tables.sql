-- Drops nine tables nothing reads or writes.
--
-- A database audit on 2026-12-05 found these with zero rows and no reference
-- in the app, the website, any edge function, any database function, view,
-- policy, trigger or cron job. pg_stat_statements (kept since 2026-11-18)
-- shows no app query against any of them. They are left over from the first
-- content engine (tasks, trends, hook bank) and the first brief review log.
-- Their definitions stay in the migrations that made them.
--
-- The guard stops the whole migration if any of them holds a row, and the
-- drops carry no CASCADE, so anything still depending on one fails loudly
-- instead of being removed with it.

do $$
declare t text; n bigint;
begin
  foreach t in array array['task_comments', 'calendar_events', 'banned_claims', 'ban_list', 'hook_bank', 'content_templates', 'format_stats', 'revenue_daily', 'brief_review_events'] loop
    execute format('select count(*) from public.%I', t) into n;
    if n > 0 then raise exception 'table % holds % rows, not dropping', t, n; end if;
  end loop;
end $$;

-- claims.calendar_event_id pointed at calendar_events; the column stays, unused.
alter table public.claims drop constraint claims_calendar_event_id_fkey;

drop table public.task_comments;
drop table public.calendar_events;
drop table public.banned_claims;
drop table public.ban_list;
drop table public.hook_bank;
drop table public.content_templates;
drop table public.format_stats;
drop table public.revenue_daily;
drop table public.brief_review_events;
