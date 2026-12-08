-- 235: a winning format for each of a campaign's posts a day. A manager can
-- pin one of the campaign's posts to the day's first post, another to its
-- second; a creator's Home shows it on the frame for that post, to watch and
-- to make again. Each entry is the id of that post (its assignment); empty
-- means any format.
--
-- Not part of the signed terms: it changes what is asked for, not what is
-- paid, so nobody is asked to sign again.

alter table public.marketplace_listings
  add column if not exists post_formats text[] not null default '{}';

alter table public.marketplace_listings drop constraint if exists marketplace_listings_post_formats_check;
alter table public.marketplace_listings
  add constraint marketplace_listings_post_formats_check
  check (cardinality(post_formats) <= 7);

comment on column public.marketplace_listings.post_formats is
  'The winning post (assignment id) to copy for each post of the day, in order; an empty string or a missing entry is any format.';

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
  -- Anything that is not a post's id is kept as any format.
  select coalesce(array_agg(case when f ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then lower(f) else '' end order by i), '{}') into v_formats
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
