-- 259: a run that makes a company's reference video into a guided post (owner, 2026-12-09).
--
-- The five reference videos a company gives are each made into a guided post
-- without anyone asking, so creators get Use format on them. Those runs are
-- marked `auto`: nobody is waiting on them, so no "Your post is ready" push
-- goes out; the app saves the post the next time the manager has it open.

alter table public.reference_posts add column if not exists auto boolean not null default false;
