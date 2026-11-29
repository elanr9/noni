-- 185: the three most viewed live posts of a campaign's company, for the
-- "Top posts" strip on the campaign page a creator reads before applying.
--
-- posts holds one row per platform, so the TikTok and Instagram rows of one
-- piece of content are added together (the same combined count view pay
-- uses). Only what is already public leaves the function: the post links and
-- their view counts. No creator, no title, no file path.
--
-- Any signed in user may ask about a campaign that is open, or one they have
-- an application on. A company in payout test mode has typed in view counts,
-- so it returns nothing.

create or replace function public.listing_top_posts(p_listing_id uuid)
returns table (
  views bigint,
  tiktok_url text,
  instagram_url text,
  posted_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  with co as (
    select l.company_id
    from public.marketplace_listings l
    join public.companies c on c.id = l.company_id
    where l.id = p_listing_id
      and auth.uid() is not null
      and not c.payout_test_mode
      and (
        l.status = 'open'
        or exists (
          select 1 from public.marketplace_applications x
          where x.listing_id = l.id and x.creator_id = auth.uid()
        )
      )
  ),
  live as (
    select
      coalesce(p.assignment_id, p.task_id) as piece,
      p.platform,
      p.post_url,
      p.posted_at,
      coalesce((select max(m.views) from public.post_metrics m where m.post_id = p.id), 0)::bigint as views
    from public.posts p
    left join public.assignments a on a.id = p.assignment_id
    left join public.content_tasks t on t.id = p.task_id
    where coalesce(a.company_id, t.company_id) = (select company_id from co)
      and coalesce(p.status, 'posted') <> 'failed'
      and p.post_url is not null
  )
  select
    sum(live.views)::bigint as views,
    max(live.post_url) filter (where live.platform = 'tiktok') as tiktok_url,
    max(live.post_url) filter (where live.platform = 'instagram') as instagram_url,
    min(live.posted_at) as posted_at
  from live
  where live.piece is not null
  group by live.piece
  having sum(live.views) > 0
  order by 1 desc
  limit 3;
$$;

revoke execute on function public.listing_top_posts(uuid) from public, anon;
grant execute on function public.listing_top_posts(uuid) to authenticated;
