-- 201. On Explore, "in this campaign" means the person creates for the company.
--
-- marketplace_feed marked every member of the company as in, so a company
-- admin or campaign manager who does not create could never see or apply to
-- their own campaign from the creator side. apply_to_listing and
-- marketplace_join already allow it (a manager who joins gets can_create), so
-- the feed now uses the same test they do: role creator or can_create.

create or replace function public.marketplace_feed()
 RETURNS TABLE(id uuid, company_id uuid, company_name text, company_website text, status text, title text, tagline text, about text, requirements text, niches text[], platforms text[], posts_per_week integer, spots integer, spots_left integer, min_age integer, start_days integer, contract_title text, contract_body text, contract_version integer, opened_at timestamp with time zone, creator_count integer, is_member boolean, application_id uuid, application_status text, application_origin text, invite_message text, signed_at timestamp with time zone, start_date date, decision_note text, niche_overlap integer, logo_path text, brand_color text, posts_per_day_min integer, posts_per_day_max integer, video_post_cents integer, static_post_cents integer, cents_per_1k_views integer, view_pay_cap_cents integer, min_views integer, company_tiktok text, company_instagram text, brief_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    l.id, l.company_id, c.name, coalesce(l.website, public.site_address(c.website)),
    l.status, l.title, l.tagline, l.about, l.requirements,
    l.niches, l.platforms, l.posts_per_week, l.spots,
    case when l.spots is null then null
      else greatest(0, l.spots - (select count(*)::int from public.marketplace_applications x where x.listing_id = l.id and x.status in ('accepted', 'offered'))) end,
    l.min_age, l.start_days,
    -- An offer or an invite carries the creator's own agreement, ready to sign.
    coalesce(a.contract_title, l.contract_title),
    case when a.status in ('offered', 'invited', 'accepted') and a.contract_body is not null then a.contract_body else l.contract_body end,
    coalesce(a.contract_version, l.contract_version),
    l.opened_at,
    (select count(*)::int from public.company_members m
      where m.company_id = l.company_id and m.removed_at is null and (m.role = 'creator' or m.can_create)),
    exists (select 1 from public.company_members m
      where m.company_id = l.company_id and m.profile_id = auth.uid() and m.removed_at is null
        and (m.role = 'creator' or m.can_create)),
    a.id, a.status, a.origin, a.invite_message, a.signed_at, a.start_date, a.decision_note,
    (select count(*)::int from unnest(l.niches) n where n = any (coalesce(cp.niches, '{}'))),
    c.logo_path, coalesce(l.brand_color, public.listing_color(c.name)), l.posts_per_day_min, l.posts_per_day_max,
    l.video_post_cents, l.static_post_cents, l.cents_per_1k_views, l.view_pay_cap_cents, l.min_views,
    l.tiktok, l.instagram,
    (select count(*)::int from public.briefs b
      where b.company_id = l.company_id and b.status = 'ready' and b.archived_at is null)
  from public.marketplace_listings l
  join public.companies c on c.id = l.company_id
  left join public.marketplace_applications a on a.listing_id = l.id and a.creator_id = auth.uid()
  left join public.creator_profiles cp on cp.user_id = auth.uid()
  where auth.uid() is not null
    and (l.status = 'open' or a.id is not null)
  order by (a.status in ('offered', 'invited')) desc nulls last, l.opened_at desc nulls last;
$function$

;
