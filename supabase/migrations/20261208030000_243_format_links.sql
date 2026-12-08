-- 243: a winning format can be a link (owner, 2026-12-08).
--
-- A new campaign has no posts of its own to hold up, so its manager pins
-- reference videos instead: any TikTok or Instagram post, from another
-- campaign or anyone's. An entry of marketplace_listings.post_formats is now
-- either a post's id (its assignment), as before, or the link to a video.
-- Anything else is still kept as '' (that place is left to the top performers).

comment on column public.marketplace_listings.post_formats is
  'Winning formats a creator''s Home leads with, in order: a post''s id (its assignment) or a link to a TikTok or Instagram video; an empty string is left to the top performers.';

create or replace function public.set_listing_post_formats(p_id uuid, p_formats text[])
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company_id uuid := public.current_company_id();
  v_formats text[];
begin
  if auth.uid() is null or v_company_id is null or not public.is_campaign_manager() then
    raise exception 'managers only' using errcode = '42501';
  end if;
  select coalesce(array_agg(
    case
      when f ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then lower(f)
      -- A link to a video on TikTok or Instagram, and nothing that could be anything else.
      when length(f) <= 300 and f ~* '^https://((www|vm|vt|m)\.)?(tiktok|instagram)\.com/[^\s<>"'']+$' then f
      else ''
    end order by i), '{}') into v_formats
  from unnest(coalesce(p_formats, '{}')) with ordinality as t(f, i)
  where i <= 7;
  update public.marketplace_listings
  set post_formats = v_formats
  where id = p_id and company_id = v_company_id;
  if not found then
    raise exception 'campaign not found' using errcode = 'P0002';
  end if;
  return v_formats;
end;
$$;

revoke execute on function public.set_listing_post_formats(uuid, text[]) from public, anon;
grant execute on function public.set_listing_post_formats(uuid, text[]) to authenticated;
