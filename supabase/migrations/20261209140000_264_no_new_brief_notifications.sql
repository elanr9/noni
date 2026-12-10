-- 264: creators are not told about every new brief (owner, 2026-12-09: "We don't need those. That's OD.").
--
-- Every saved guided post or outline put a "New brief" row in each creator's notifications and sent a push
-- (notify_brief_published, with the notify-brief function). A company's reference videos alone make five posts
-- at once. The trigger and its function go; a new brief simply shows in Briefs and under Winning formats.

drop trigger if exists library_briefs_notify_published on public.library_briefs;
drop function if exists public.notify_brief_published();
