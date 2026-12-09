-- 250: a brief a manager edits reaches every creator (owner, 2026-12-08: "I updated
-- the brief and it is still not reflecting on the creator side"). Each creator's
-- own version of a guided brief (post_variants, 183) was frozen the first time
-- they opened it and kept forever, so an edit after that never reached them.
-- Now a change to the brief's clips or Long Text clears every creator's saved
-- words; their slot stays, so the next open builds their version from the brief
-- as it stands and they still get their own order and wording.
create or replace function public.reset_post_variants_on_brief_edit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.clips is distinct from old.clips or new.lt is distinct from old.lt then
    update public.post_variants
    set clips = null, long_text = null, sig = null, updated_at = now()
    where library_brief_id = new.id
      and (clips is not null or long_text is not null);
  end if;
  return new;
end;
$$;
revoke all on function public.reset_post_variants_on_brief_edit() from public, anon, authenticated;

drop trigger if exists library_briefs_reset_post_variants on public.library_briefs;
create trigger library_briefs_reset_post_variants
  after update of clips, lt on public.library_briefs
  for each row execute function public.reset_post_variants_on_brief_edit();
