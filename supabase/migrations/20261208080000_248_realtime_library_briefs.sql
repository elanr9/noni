-- 248: a brief a manager changes reaches the creators' phones at once
-- (owner, 2026-12-08). library_briefs joins the realtime publication; who may
-- read a row is still decided by its policies.

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'library_briefs'
  ) then
    alter publication supabase_realtime add table public.library_briefs;
  end if;
end $$;
