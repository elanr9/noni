-- 230: a creator's profile, as a company reads it, lists every campaign the
-- creator is in now or was in before, not only the ones with a post live.
-- Each row says whether they are in it now (`active`). Nothing is typed in by
-- the creator: it is read from membership and from their posts.

create or replace function public.creator_profile_extras(p_creator_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare
  v_company_id uuid := public.current_company_id();
begin
  if auth.uid() is null or v_company_id is null or not public.is_campaign_manager() then
    raise exception 'managers only' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.marketplace_applications a
    where a.company_id = v_company_id and a.creator_id = p_creator_id
  ) and not exists (
    select 1 from public.company_members m
    where m.company_id = v_company_id and m.profile_id = p_creator_id and m.removed_at is null
  ) then
    raise exception 'not your creator' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'linkedin', (select cp.linkedin from public.creator_profiles cp where cp.user_id = p_creator_id),
    'x', (select cp.x from public.creator_profiles cp where cp.user_id = p_creator_id),
    'experience', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'name', e.name, 'logo_path', e.logo_path, 'posts', e.posts, 'views', e.views, 'active', e.active
      ) order by e.active desc, e.posts desc, e.views desc, e.name)
      from (
        select c.id, c.name, c.logo_path,
          coalesce(s.posts, 0)::int as posts,
          coalesce(s.views, 0)::bigint as views,
          coalesce(mb.active, false) as active
        from public.companies c
        left join lateral (
          select bool_or(cm.removed_at is null) as active
          from public.company_members cm
          where cm.company_id = c.id and cm.profile_id = p_creator_id
            and (cm.role = 'creator' or cm.can_create)
        ) mb on true
        left join lateral (
          select count(distinct p.id) as posts, coalesce(sum(pm.views), 0) as views
          from public.posts p
          join public.assignments a on a.id = p.assignment_id
          left join lateral (
            select max(m.views) as views from public.post_metrics m where m.post_id = p.id
          ) pm on true
          where a.creator_id = p_creator_id and a.company_id = c.id
        ) s on true
        where mb.active is not null or coalesce(s.posts, 0) > 0
      ) e
    ), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.creator_profile_extras(uuid) from public, anon;
grant execute on function public.creator_profile_extras(uuid) to authenticated;
