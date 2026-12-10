-- 260: a manager can read the profile of a creator on their own team (owner, 2026-12-09).
--
-- marketplace_creators had three scopes: applicants, invited, and everyone
-- NOT on the team (browsing). The manager's creator page asked for the last
-- one, so the profile of anyone already on the team came back empty: the page
-- showed a name and nothing the creator had filled in. 'team' is the people
-- on the team. Nothing else changes.

CREATE OR REPLACE FUNCTION public.marketplace_creators(p_listing_id uuid DEFAULT NULL::uuid, p_scope text DEFAULT 'all'::text, p_search text DEFAULT NULL::text, p_niches text[] DEFAULT NULL::text[], p_gender text DEFAULT NULL::text, p_min_age integer DEFAULT NULL::integer, p_max_age integer DEFAULT NULL::integer, p_min_views bigint DEFAULT NULL::bigint, p_min_earned_cents bigint DEFAULT NULL::bigint, p_min_followers integer DEFAULT NULL::integer, p_experience text DEFAULT NULL::text, p_sort text DEFAULT 'match'::text, p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_company_id uuid := public.current_company_id();
  v_out jsonb;
begin
  if auth.uid() is null or v_company_id is null or not public.is_campaign_manager() then
    raise exception 'managers only' using errcode = '42501';
  end if;

  with rows as (
    select r.* from public.marketplace_creator_rows(v_company_id, p_listing_id) r
    where (case coalesce(p_scope, 'all')
        when 'applicants' then r.application_status = 'applied'
        when 'invited' then r.application_status in ('invited', 'offered')
        -- The people on the team: a manager opening one of their own creators (migration 260).
        when 'team' then r.is_member
        -- Browsing: people who are not on the team yet.
        else not r.is_member
      end)
      and (p_search is null or trim(p_search) = ''
        or r.full_name ilike '%' || trim(p_search) || '%'
        or r.tiktok ilike '%' || trim(leading '@' from trim(p_search)) || '%'
        or r.instagram ilike '%' || trim(leading '@' from trim(p_search)) || '%')
      and (p_niches is null or cardinality(p_niches) = 0 or r.niches && p_niches)
      and (p_gender is null or r.gender = p_gender)
      and (p_min_age is null or r.age >= p_min_age)
      and (p_max_age is null or r.age <= p_max_age)
      and (p_min_views is null or r.total_views >= p_min_views)
      and (p_min_earned_cents is null or r.total_earned_cents >= p_min_earned_cents)
      and (p_min_followers is null or coalesce(r.followers, 0) >= p_min_followers)
      and (p_experience is null or r.experience = p_experience)
  ),
  page as (
    select * from rows r
    order by
      case when p_sort = 'views' then r.total_views end desc nulls last,
      case when p_sort = 'earned' then r.total_earned_cents end desc nulls last,
      case when p_sort = 'followers' then r.followers end desc nulls last,
      case when p_sort = 'newest' then extract(epoch from coalesce(r.applied_at, r.joined_at)) end desc nulls last,
      r.match_score desc, r.total_views desc, r.joined_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 300)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from rows),
    'rows', coalesce((select jsonb_agg(to_jsonb(p)) from page p), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$function$;
