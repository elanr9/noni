-- Long Text copies. The text a manager saves on a Long Text post is the
-- master; each creator films under a copy with a few small changes so no two
-- accounts post the same string. The copies are written by the
-- long-text-variants function and kept here as { for, texts, at }, where
-- `for` is the master they were made from. The app never writes this column,
-- so its own saves of the row leave it alone.

alter table public.library_briefs add column if not exists variants jsonb;
