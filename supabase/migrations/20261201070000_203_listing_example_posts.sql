-- 203: the campaign page's example posts.
--
-- listing_briefs (migration 190) read the old briefs table, which is empty:
-- the briefs a company saves live in library_briefs. A creator looking at a
-- campaign now gets up to three of the company's outlines (a title, the kind
-- of post and its one line), newest first, to see the kind of posts it wants.
-- Guided briefs hold the script and stay out. The same people may ask as for
-- the feed row: a signed in user, about a campaign that is open or one they
-- have an application on.

drop function if exists public.listing_briefs(uuid);

create function public.listing_briefs(p_listing_id uuid)
returns table (
  title text,
  type text,
  notes text
)
language sql
stable
security definer
set search_path = public
as $$
  select trim(b.title), b.type, nullif(trim(b.notes), '')
  from public.marketplace_listings l
  join public.library_briefs b on b.company_id = l.company_id
  where l.id = p_listing_id
    and auth.uid() is not null
    and (
      l.status = 'open'
      or exists (
        select 1 from public.marketplace_applications x
        where x.listing_id = l.id and x.creator_id = auth.uid()
      )
    )
    and b.kind = 'Outline'
    and nullif(trim(b.title), '') is not null
  order by b.created_at desc nulls last
  limit 3;
$$;

revoke execute on function public.listing_briefs(uuid) from public, anon;
grant execute on function public.listing_briefs(uuid) to authenticated;
