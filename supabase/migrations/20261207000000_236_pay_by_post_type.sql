-- 236: pay by post type (owner, 2026-12-07). A campaign pays a rate for each
-- kind of post: a slideshow (static_post_cents, as before), a video
-- (video_post_cents, now any video with no rate of its own), and a rate of its
-- own for a long text post, a talking head and a green screen when the company
-- sets one (type_rates). A long text post starts at $5. A company can set any
-- of them to $5 or more (the video floor was $10); Noni can set any number
-- from ops. View pay, its cap and the minimum views stay one setting for the
-- whole campaign.
--
-- type_rates rides in the same pay terms a creator signs and a post is stamped
-- with, so changing a rate asks creators to sign again like any other pay
-- change. Terms signed before this carry no type_rates: their posts are paid
-- the video rate they signed for.
--
-- Reverse: drop column marketplace_listings.type_rates, drop function
-- post_pay_key, type_rate, and re-create the functions below from migration
-- 226/229.

alter table public.marketplace_listings
  add column if not exists type_rates jsonb not null default '{"long_text": 500}'::jsonb;
alter table public.marketplace_listings drop constraint if exists marketplace_listings_type_rates_check;
alter table public.marketplace_listings
  add constraint marketplace_listings_type_rates_check check (jsonb_typeof(type_rates) = 'object');
comment on column public.marketplace_listings.type_rates is
  'Cents per post for a kind of video with its own rate: long_text, talking_head, green_screen. A kind left out is paid video_post_cents. A slideshow is static_post_cents.';

-- What a post is paid as: slideshow, long_text, talking_head, green_screen or video.
create or replace function public.post_pay_key(p_assignment public.assignments)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select case lb.type
        when 'Slideshow' then 'slideshow'
        when 'Long Text' then 'long_text'
        when 'Talking Head' then 'talking_head'
        when 'Greenscreen' then 'green_screen' end
      from public.library_briefs lb where lb.id = p_assignment.library_brief_id),
    (select case when b.format = 'photo_carousel' then 'slideshow' end
      from public.briefs b where b.id = p_assignment.brief_id),
    'video');
$$;
revoke all on function public.post_pay_key(public.assignments) from public, anon, authenticated;

-- The cents a kind of post is paid under a set of pay terms.
create or replace function public.type_rate(p_rates jsonb, p_key text)
returns int
language sql
immutable
set search_path = public
as $$
  select case
    when p_key = 'slideshow' then coalesce((p_rates ->> 'static_post_cents')::int, 0)
    else coalesce(nullif(p_rates -> 'type_rates' ->> p_key, '')::int, (p_rates ->> 'video_post_cents')::int, 0)
  end;
$$;


CREATE OR REPLACE FUNCTION public.listing_pay_terms(l marketplace_listings)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'video_post_cents', l.video_post_cents,
    'static_post_cents', l.static_post_cents,
    'cents_per_1k_views', l.cents_per_1k_views,
    'view_pay_cap_cents', l.view_pay_cap_cents,
    'min_views', l.min_views,
    'type_rates', l.type_rates,
    'posts_per_day_min', l.posts_per_day_min,
    'posts_per_day_max', l.posts_per_day_max,
    'post_days', to_jsonb(l.post_days)
  );
$function$;

CREATE OR REPLACE FUNCTION public.company_pay_rates(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.creator_pay_rates() || coalesce((
    select jsonb_build_object(
      'video_post_cents', l.video_post_cents,
      'static_post_cents', l.static_post_cents,
      'cents_per_1k_views', l.cents_per_1k_views,
      'view_pay_cap_cents', l.view_pay_cap_cents,
      'min_views', l.min_views,
      'type_rates', l.type_rates
    )
    from public.marketplace_listings l
    where l.company_id = p_company_id
    order by (l.status = 'open') desc, l.updated_at desc
    limit 1
  ), '{}'::jsonb)
$function$;

CREATE OR REPLACE FUNCTION public.terms_lines(p_old jsonb, p_new jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v jsonb := '[]'::jsonb;
  o int;
  n int;
  o2 int;
  n2 int;
  v_old_views boolean;
  v_new_views boolean;
  posts text;
  k text;
  lbl text;
begin
  o := coalesce((p_old ->> 'video_post_cents')::int, 0);
  n := coalesce((p_new ->> 'video_post_cents')::int, 0);
  if o <> n then
    v := v || jsonb_build_object('key', 'video', 'label', 'A video',
      'from', case when o = 0 then 'None' else public.cents_label(o) end,
      'to', case when n = 0 then 'None' else public.cents_label(n) end, 'worse', n < o);
  end if;

  o := coalesce((p_old ->> 'static_post_cents')::int, 0);
  n := coalesce((p_new ->> 'static_post_cents')::int, 0);
  if o <> n then
    v := v || jsonb_build_object('key', 'slideshow', 'label', 'A slideshow',
      'from', case when o = 0 then 'None' else public.cents_label(o) end,
      'to', case when n = 0 then 'None' else public.cents_label(n) end, 'worse', n < o);
  end if;

  -- A kind of video with a rate of its own on either side.
  for k, lbl in select * from (values ('long_text', 'A long text post'), ('talking_head', 'A talking head'), ('green_screen', 'A green screen')) t(k, lbl) loop
    if (p_old -> 'type_rates') ? k or (p_new -> 'type_rates') ? k then
      o := public.type_rate(p_old, k);
      n := public.type_rate(p_new, k);
      if o <> n then
        v := v || jsonb_build_object('key', k, 'label', lbl,
          'from', public.cents_label(o), 'to', public.cents_label(n), 'worse', n < o);
      end if;
    end if;
  end loop;

  -- View pay is off when either number is zero.
  o := coalesce((p_old ->> 'cents_per_1k_views')::int, 0);
  n := coalesce((p_new ->> 'cents_per_1k_views')::int, 0);
  o2 := coalesce((p_old ->> 'view_pay_cap_cents')::int, 0);
  n2 := coalesce((p_new ->> 'view_pay_cap_cents')::int, 0);
  v_old_views := o > 0 and o2 > 0;
  v_new_views := n > 0 and n2 > 0;
  if v_old_views <> v_new_views then
    v := v || jsonb_build_object('key', 'views', 'label', 'Per 1,000 views',
      'from', case when v_old_views then public.cents_label(o) else 'None' end,
      'to', case when v_new_views then public.cents_label(n) else 'None' end,
      'worse', v_old_views);
    if v_new_views then
      v := v || jsonb_build_object('key', 'cap', 'label', 'Most view pay a post',
        'from', 'None', 'to', public.cents_label(n2), 'worse', false);
    end if;
  elsif v_new_views then
    if o <> n then
      v := v || jsonb_build_object('key', 'views', 'label', 'Per 1,000 views',
        'from', public.cents_label(o), 'to', public.cents_label(n), 'worse', n < o);
    end if;
    if o2 <> n2 then
      v := v || jsonb_build_object('key', 'cap', 'label', 'Most view pay a post',
        'from', public.cents_label(o2), 'to', public.cents_label(n2), 'worse', n2 < o2);
    end if;
  end if;

  o := coalesce((p_old ->> 'min_views')::int, 0);
  n := coalesce((p_new ->> 'min_views')::int, 0);
  if o <> n then
    v := v || jsonb_build_object('key', 'min_views', 'label', 'Views to get paid',
      'from', to_char(o, 'FM999,999,990'), 'to', to_char(n, 'FM999,999,990'), 'worse', n > o);
  end if;

  if p_old ? 'posts_per_day_min' and p_new ? 'posts_per_day_min' then
    o := (p_old ->> 'posts_per_day_min')::int;
    n := (p_new ->> 'posts_per_day_min')::int;
    o2 := greatest(o, coalesce((p_old ->> 'posts_per_day_max')::int, o));
    n2 := greatest(n, coalesce((p_new ->> 'posts_per_day_max')::int, n));
    if o <> n or o2 <> n2 then
      v := v || jsonb_build_object('key', 'posts', 'label', 'Posts a day',
        'from', case when o2 > o then o || ' to ' || o2 else o::text end,
        'to', case when n2 > n then n || ' to ' || n2 else n::text end,
        -- More asked for, or fewer paid for.
        'worse', n > o or n2 < o2);
    end if;
  end if;

  if p_old ? 'post_days' and p_new ? 'post_days' and (p_old -> 'post_days') <> (p_new -> 'post_days') then
    v := v || jsonb_build_object('key', 'days', 'label', 'Days',
      'from', public.short_days(public.post_days_label(array(select jsonb_array_elements_text(p_old -> 'post_days')::smallint))),
      'to', public.short_days(public.post_days_label(array(select jsonb_array_elements_text(p_new -> 'post_days')::smallint))),
      'worse', true);
  end if;

  if p_old ? 'extra' and p_new ? 'extra' and (p_old ->> 'extra') <> (p_new ->> 'extra') then
    v := v || jsonb_build_object('key', 'extra', 'label', 'Company terms',
      'from', null, 'to', 'Changed', 'worse', true);
  end if;
  return v;
end;
$function$;

CREATE OR REPLACE FUNCTION public.listing_contract(l marketplace_listings, p_company text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select format(
$c$1. The work. The Creator makes short videos and posts for the Company from the briefs in Noni and posts them on the Creator's own accounts. The Creator must post %1$s a day%4$s. This is required, not a target. If the Creator posts fewer than %5$s on a day they are due, the Company may end this agreement at once. The first post is due within %2$s days of signing.

2. Pay. The Company pays the Creator through Noni.
%3$s
Payout: every Sunday to the Creator's bank, once the Creator's payout setup is done
Only posts approved in Noni are paid. A slideshow is paid once the Company approves its music. Drafts and unpublished posts are not paid. A post that is deleted, made private or taken down by the platform within 30 days of posting is not paid. Expenses are not reimbursed. Noni counts the views and its count sets the pay. Pay comes from the budget the Company holds in Noni. These pay terms apply to every post the Creator hands in for review while this agreement is in effect, and they keep applying to those posts after it ends or is replaced.

3. Approval. Every post is reviewed in Noni before it goes live. Posts stay up for at least 90 days.

4. Content rights. The Creator keeps ownership of the content. The Creator gives the Company a worldwide, royalty free licence with no end date to use, copy, edit and share the content made under this agreement. The Company may repost it on its own social accounts, website and app store pages, run it as paid ads, cut it together with other clips, and add captions, music or its logo. The licence continues after this agreement ends, and the Creator will not ask for the content to be taken down.

5. Name and face. The licence covers the Creator's name, handle, voice and likeness as they appear in the content.

6. Ad codes. When the Company asks, the Creator gives it the platform's ad code for a post (TikTok Spark Ads, Instagram partnership ads) so the Company can run that post as an ad.

7. Original work. The content is the Creator's own. It uses only music and sounds the platform clears for commercial use, and shows no other person, brand or copyrighted work without permission.

8. Honesty. The Creator follows the brief, says only what the brief allows about the product, and gives only the Creator's honest opinion. The Creator labels the content as a paid partnership, clearly and in the post itself, as the FTC and each platform require. No bought views, likes or followers. The Company answers for what its briefs say about the product.

9. Confidentiality. The Creator keeps briefs, unreleased product details and the terms of this agreement private.

10. Independent contractor. The Creator is an independent contractor, not an employee, agent or partner of the Company or of Noni, and cannot sign or speak for either. The Creator chooses when and where to work, uses the Creator's own equipment, is free to work with others, and is responsible for the Creator's own taxes and insurance. The Creator is 18 or older.

11. Tax forms. The Creator gives Noni a W-9 before the first payout, or a W-8BEN outside the United States. Noni sends a 1099-NEC for each year the Creator's pay reaches the IRS reporting amount.

12. Noni. Noni is the software the Company and the Creator use. Noni is not a party to this agreement. It writes this agreement from the campaign's terms, keeps the signed copy, counts views and pays the Creator on the Company's behalf. The Company and the Creator answer to each other for what they promise here.

13. Ending it. Either side can end this agreement at any time in Noni: the Company by removing the Creator, the Creator by leaving the campaign. Posts handed in for review before it ends are still paid under it once approved, and sections 4, 5, 7 and 9 stay.

14. Whole agreement and changes. This is the whole agreement between the Company and the Creator for this campaign. It changes only by a new agreement signed in Noni. The Company can send the Creator a new agreement in Noni with the day it starts. One that lowers any pay, raises the views a post needs, asks for more posts a day, pays for fewer posts a day, changes the days posts are due or changes the Company's own section starts no sooner than 7 days after it is sent. A new agreement applies only once the Creator signs it, and only to posts handed in for review on or after the day it starts. The Creator has at least 7 days to sign. If the Creator has not signed by the day Noni shows, this agreement ends on that day as section 13 describes, and the Creator hands in no more posts until a new agreement is signed. The Noni Terms of Service apply to each side's use of Noni.

15. Signing. Both sides agree to sign and receive this agreement electronically. The Company signs by accepting or inviting the Creator in Noni, or by sending a new agreement. The Creator signs by typing the Creator's full legal name and tapping Sign, which has the same effect as a handwritten signature. Each side can open and save the signed copy in Noni at any time.$c$,
    case when l.posts_per_day_max > l.posts_per_day_min
      then l.posts_per_day_min || ' to ' || l.posts_per_day_max || ' posts'
      when l.posts_per_day_min = 1 then '1 post' else l.posts_per_day_min || ' posts' end,
    greatest(1, coalesce(l.start_days, 3)),
    -- A pay line that is zero is left out: the agreement says only what is paid.
    concat_ws(E'\n',
      case when l.video_post_cents > 0 then 'Video: ' || public.cents_label(l.video_post_cents) || ' ' || w.paid_when end,
      case when l.static_post_cents > 0 then 'Slideshow: ' || public.cents_label(l.static_post_cents) || ' ' || w.paid_when end,
      case when coalesce((l.type_rates ->> 'long_text')::int, 0) > 0 then 'Long text: ' || public.cents_label((l.type_rates ->> 'long_text')::int) || ' ' || w.paid_when end,
      case when coalesce((l.type_rates ->> 'talking_head')::int, 0) > 0 then 'Talking head: ' || public.cents_label((l.type_rates ->> 'talking_head')::int) || ' ' || w.paid_when end,
      case when coalesce((l.type_rates ->> 'green_screen')::int, 0) > 0 then 'Green screen: ' || public.cents_label((l.type_rates ->> 'green_screen')::int) || ' ' || w.paid_when end,
      case when l.cents_per_1k_views > 0 and l.view_pay_cap_cents > 0 then
        'Views: ' || public.cents_label(l.cents_per_1k_views)
        || ' for every 1,000 views, TikTok and Instagram combined, in the 30 days after posting, up to '
        || public.cents_label(l.view_pay_cap_cents) || ' a post' end
    ),
    case when public.post_days_label(l.post_days) = '' then '' else ', ' || public.post_days_label(l.post_days) end,
    case when l.posts_per_day_min = 1 then '1 post' else l.posts_per_day_min || ' posts' end
  ) || case when nullif(trim(coalesce(l.extra_terms, '')), '') is null then '' else
    E'\n\n16. Added by the Company. ' || trim(l.extra_terms)
    || E'\nWhere this section conflicts with sections 1 to 15, those sections apply.' end
  from (select case when coalesce(l.min_views, 0) > 0
      then 'once it is live and has ' || to_char(l.min_views, 'FM999,999,990') || ' views on TikTok or Instagram'
      else 'once it is live' end as paid_when) w;
$function$;

CREATE OR REPLACE FUNCTION public.listing_with_terms(l marketplace_listings, p_patch jsonb, p_floors boolean)
 RETURNS marketplace_listings
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_min int;
begin
  -- Pay Noni set is not the company's to move.
  if p_floors and l.terms_by_noni then
    p_patch := p_patch - 'type_rates' - 'video_post_cents' - 'static_post_cents' - 'cents_per_1k_views' - 'view_pay_cap_cents' - 'min_views';
  end if;
  v_min := least(7, greatest(1, coalesce(nullif(p_patch ->> 'posts_per_day_min', '')::int, l.posts_per_day_min)));
  l.posts_per_day_max := least(7, greatest(v_min, coalesce(nullif(p_patch ->> 'posts_per_day_max', '')::int, l.posts_per_day_max)));
  l.posts_per_day_min := v_min;
  if jsonb_typeof(p_patch -> 'post_days') = 'array' then
    select coalesce(array_agg(distinct d order by d), l.post_days) into l.post_days
    from (select (v)::smallint as d from jsonb_array_elements_text(p_patch -> 'post_days') v where v ~ '^[0-6]$') x;
  end if;
  l.posts_per_week := least(50, v_min * cardinality(l.post_days));
  l.video_post_cents := greatest(case when p_floors then least(500, l.video_post_cents) else 0 end, coalesce(nullif(p_patch ->> 'video_post_cents', '')::int, l.video_post_cents));
  l.static_post_cents := greatest(case when p_floors then least(500, l.static_post_cents) else 0 end, coalesce(nullif(p_patch ->> 'static_post_cents', '')::int, l.static_post_cents));
  l.cents_per_1k_views := greatest(case when p_floors then least(100, l.cents_per_1k_views) else 0 end, coalesce(nullif(p_patch ->> 'cents_per_1k_views', '')::int, l.cents_per_1k_views));
  l.view_pay_cap_cents := greatest(0, coalesce(nullif(p_patch ->> 'view_pay_cap_cents', '')::int, l.view_pay_cap_cents));
  l.min_views := greatest(0, coalesce(nullif(p_patch ->> 'min_views', '')::int, l.min_views));
  -- The whole map is sent: a kind left out goes back to the video rate.
  if jsonb_typeof(p_patch -> 'type_rates') = 'object' then
    select coalesce(jsonb_object_agg(t.k,
        greatest(case when p_floors then least(500, coalesce((l.type_rates ->> t.k)::int, 500)) else 0 end, t.v::int)), '{}'::jsonb)
    into l.type_rates
    from jsonb_each_text(p_patch -> 'type_rates') as t(k, v)
    where t.k in ('long_text', 'talking_head', 'green_screen') and t.v ~ '^[0-9]{1,7}$';
  end if;
  if p_patch ? 'extra_terms' then
    l.extra_terms := nullif(left(trim(p_patch ->> 'extra_terms'), 4000), '');
  end if;
  return l;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ops_save_campaign_terms(p_listing_id uuid, p_terms jsonb, p_starts_on date, p_actor uuid, p_request_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_old public.marketplace_listings;
  v_new public.marketplace_listings;
  v_company public.companies;
  v_change uuid;
begin
  select * into v_old from public.marketplace_listings where id = p_listing_id for update;
  if v_old.id is null then
    raise exception 'listing not found';
  end if;
  select * into v_company from public.companies where id = v_old.company_id;
  v_new := public.listing_with_terms(v_old, coalesce(p_terms, '{}'::jsonb), false);
  if v_new.video_post_cents = 0 and v_new.static_post_cents = 0
     and (v_new.cents_per_1k_views = 0 or v_new.view_pay_cap_cents = 0) then
    raise exception 'A campaign has to pay for something';
  end if;

  update public.marketplace_listings l set
    posts_per_day_min = v_new.posts_per_day_min,
    posts_per_day_max = v_new.posts_per_day_max,
    post_days = v_new.post_days,
    posts_per_week = v_new.posts_per_week,
    video_post_cents = v_new.video_post_cents,
    static_post_cents = v_new.static_post_cents,
    type_rates = v_new.type_rates,
    cents_per_1k_views = v_new.cents_per_1k_views,
    view_pay_cap_cents = v_new.view_pay_cap_cents,
    min_views = v_new.min_views,
    extra_terms = v_new.extra_terms,
    terms_by_noni = v_new.video_post_cents < 500 or v_new.static_post_cents < 500 or v_new.cents_per_1k_views < 100
      or exists (select 1 from jsonb_each_text(v_new.type_rates) r(k, v) where r.v::int < 500),
    updated_at = now()
  where l.id = v_old.id
  returning * into v_new;

  update public.marketplace_listings
    set contract_body = public.listing_contract(v_new, v_company.name),
        contract_version = contract_version + 1
    where id = v_new.id
      and contract_body is distinct from public.listing_contract(v_new, v_company.name)
    returning * into v_new;
  if v_new.id is null then
    select * into v_new from public.marketplace_listings where id = p_listing_id;
  end if;

  v_change := public.campaign_terms_changed(v_old, v_new, p_actor, 'noni', p_starts_on, p_request_id);

  if p_request_id is not null then
    update public.terms_requests
      set status = 'done', handled_by = p_actor, handled_at = now(), change_id = v_change
      where id = p_request_id and company_id = v_new.company_id and status = 'open';
  end if;

  if v_change is not null then
    perform public.marketplace_notify(
      v_new.company_id, public.marketplace_manager_ids(v_new.company_id), 'campaign_terms_set',
      'Your new creator pay is set!',
      'Click here to view your campaign',
      'noni://manager/' || v_new.company_id || '/market',
      jsonb_build_object('listing_id', v_new.id, 'change_id', v_change)
    );
  end if;
  return jsonb_build_object('change_id', v_change, 'listing', to_jsonb(v_new));
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_marketplace_listing(p_id uuid, p_patch jsonb)
 RETURNS marketplace_listings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_company_id uuid := public.current_company_id();
  v_company public.companies;
  v_row public.marketplace_listings;
  v_status text;
  v_before text;
  v_body text;
  v_day_min int;
  v_day_max int;
  v_days smallint[];
  v_app public.marketplace_applications;
  v_old public.marketplace_listings;
begin
  if auth.uid() is null or v_company_id is null or not public.is_campaign_manager() then
    raise exception 'managers only' using errcode = '42501';
  end if;
  select * into v_company from public.companies where id = v_company_id;

  if p_id is null then
    insert into public.marketplace_listings (company_id, title, created_by, brand_color, website)
    values (
      v_company_id,
      coalesce(nullif(trim(p_patch ->> 'title'), ''), v_company.name || ' creators'),
      auth.uid(),
      public.listing_color(v_company.name),
      public.site_address(v_company.website)
    )
    returning * into v_row;
  else
    select * into v_row from public.marketplace_listings
      where id = p_id and company_id = v_company_id for update;
    if v_row.id is null then
      raise exception 'listing not found';
    end if;
  end if;
  v_before := v_row.contract_body;
  v_old := v_row;
  -- Pay Noni set under the floors is not the company's to move.
  if v_row.terms_by_noni then
    p_patch := p_patch - 'type_rates' - 'video_post_cents' - 'static_post_cents' - 'cents_per_1k_views' - 'view_pay_cap_cents' - 'min_views';
  end if;

  v_status := coalesce(nullif(p_patch ->> 'status', ''), v_row.status);
  if v_status not in ('draft', 'open', 'paused', 'closed') then
    raise exception 'unknown status';
  end if;
  v_day_min := least(7, greatest(1, coalesce(nullif(p_patch ->> 'posts_per_day_min', '')::int, v_row.posts_per_day_min)));
  v_day_max := least(7, greatest(v_day_min, coalesce(nullif(p_patch ->> 'posts_per_day_max', '')::int, v_row.posts_per_day_max)));
  if jsonb_typeof(p_patch -> 'post_days') = 'array' then
    select array_agg(distinct d order by d) into v_days
    from (select (v)::smallint as d from jsonb_array_elements_text(p_patch -> 'post_days') v where v ~ '^[0-6]$') x;
  end if;
  if v_days is null or cardinality(v_days) = 0 then
    v_days := v_row.post_days;
  end if;

  update public.marketplace_listings l set
    title = coalesce(nullif(left(trim(p_patch ->> 'title'), 80), ''), l.title),
    tagline = case when p_patch ? 'tagline' then nullif(left(trim(p_patch ->> 'tagline'), 140), '') else l.tagline end,
    about = case when p_patch ? 'about' then nullif(left(trim(p_patch ->> 'about'), 2000), '') else l.about end,
    requirements = case when p_patch ? 'requirements' then nullif(left(trim(p_patch ->> 'requirements'), 1000), '') else l.requirements end,
    niches = case when jsonb_typeof(p_patch -> 'niches') = 'array'
      then coalesce((select array_agg(distinct lower(trim(v))) from jsonb_array_elements_text(p_patch -> 'niches') v where trim(v) <> ''), '{}')
      else l.niches end,
    platforms = case when jsonb_typeof(p_patch -> 'platforms') = 'array'
      then coalesce((select array_agg(distinct lower(trim(v))) from jsonb_array_elements_text(p_patch -> 'platforms') v where trim(v) <> ''), '{}')
      else l.platforms end,
    posts_per_day_min = v_day_min,
    posts_per_day_max = v_day_max,
    post_days = v_days,
    posts_per_week = least(50, v_day_min * cardinality(v_days)),
    video_post_cents = greatest(least(500, l.video_post_cents), coalesce(nullif(p_patch ->> 'video_post_cents', '')::int, l.video_post_cents)),
    static_post_cents = greatest(least(500, l.static_post_cents), coalesce(nullif(p_patch ->> 'static_post_cents', '')::int, l.static_post_cents)),
    type_rates = (public.listing_with_terms(l, p_patch, true)).type_rates,
    cents_per_1k_views = greatest(least(100, l.cents_per_1k_views), coalesce(nullif(p_patch ->> 'cents_per_1k_views', '')::int, l.cents_per_1k_views)),
    view_pay_cap_cents = greatest(0, coalesce(nullif(p_patch ->> 'view_pay_cap_cents', '')::int, l.view_pay_cap_cents)),
    min_views = greatest(0, coalesce(nullif(p_patch ->> 'min_views', '')::int, l.min_views)),
    brand_color = case when (p_patch ->> 'brand_color') ~ '^#[0-9a-fA-F]{6}$' then upper(p_patch ->> 'brand_color') else l.brand_color end,
    spots = case when p_patch ? 'spots' then nullif(p_patch ->> 'spots', '')::int else l.spots end,
    min_age = greatest(18, coalesce(nullif(p_patch ->> 'min_age', '')::int, l.min_age)),
    start_days = coalesce(nullif(p_patch ->> 'start_days', '')::int, l.start_days),
    contract_title = coalesce(nullif(left(trim(p_patch ->> 'contract_title'), 80), ''), l.contract_title),
    -- The company's own section. The standard terms are not the company's to edit:
    -- a contract_body sent by an older client is ignored.
    extra_terms = case when p_patch ? 'extra_terms' then nullif(left(trim(p_patch ->> 'extra_terms'), 4000), '') else l.extra_terms end,
    -- Links: cleaned to a bare address and bare handles; anything else is dropped.
    website = case when p_patch ? 'website' then public.site_address(p_patch ->> 'website') else l.website end,
    tiktok = case when p_patch ? 'tiktok' then public.social_handle(p_patch ->> 'tiktok') else l.tiktok end,
    instagram = case when p_patch ? 'instagram' then public.social_handle(p_patch ->> 'instagram') else l.instagram end,
    status = v_status,
    opened_at = case when v_status = 'open' and l.status <> 'open' then now() else l.opened_at end,
    updated_at = now()
  where l.id = v_row.id
  returning * into v_row;

  -- The agreement is always written from the campaign as it now stands.
  v_body := public.listing_contract(v_row, v_company.name);
  if v_body is distinct from v_row.contract_body then
    update public.marketplace_listings
      set contract_body = v_body,
          contract_version = case when p_id is null then contract_version else contract_version + 1 end
      where id = v_row.id returning * into v_row;
  end if;

  -- Offers not signed yet follow the new text. Terms that moved go to every
  -- creator who signed the old ones as a new agreement with a start date; the
  -- one they signed stands until then.
  if p_id is not null then
    perform public.campaign_terms_changed(
      v_old, v_row, auth.uid(), 'company', nullif(p_patch ->> 'terms_start', '')::date, null);
  end if;
  return v_row;
end;
$function$;

CREATE OR REPLACE FUNCTION public.pay_assignment(p_assignment uuid, p_views integer, p_post_id uuid DEFAULT NULL::uuid, p_best_post_views integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_rates jsonb;
  v_fee_bps int;
  v_a public.assignments%rowtype;
  v_format text;
  v_base_target int;
  v_views int;
  v_best int;
  v_view_target int;
  v_base_owed int;
  v_view_owed int;
  v_balance int;
  v_debit int;
  v_paid_base int := 0;
  v_paid_views int := 0;
  v_short boolean := false;
begin
  select * into v_a from public.assignments where id = p_assignment for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_assignment');
  end if;
  -- The pay this post was handed in under. A post from before posts carried
  -- their own pay falls back to the creator's agreement.
  v_rates := public.creator_pay_rates()
    || coalesce(v_a.pay_terms, public.assignment_pay_rates(v_a.company_id, v_a.creator_id));
  v_fee_bps := coalesce((v_rates->>'noni_fee_bps')::int, 0);

  select coalesce(b.format, 'video') into v_format
  from public.briefs b where b.id = v_a.brief_id;
  v_format := coalesce(v_format, 'video');

  -- Static posts earn only after the manager approves the music.
  if v_format = 'photo_carousel' and v_a.music_approved_at is null then
    return jsonb_build_object('ok', true, 'reason', 'awaiting_music_approval',
      'paid_base_cents', 0, 'paid_view_cents', 0);
  end if;

  -- Views never go backwards: a platform undercount cannot claw back pay.
  -- Combined views, for view pay.
  v_views := greatest(coalesce(p_views, 0), v_a.paid_views);
  -- One platform's views, for the minimum.
  v_best := coalesce(p_best_post_views, coalesce(p_views, 0));

  -- Base pay once one platform's post reaches the minimum. Pay already
  -- credited is never taken back.
  v_base_target := case
    when v_best < (v_rates->>'min_views')::int then v_a.base_paid_cents
    else public.type_rate(v_rates, public.post_pay_key(v_a)) end;
  v_view_target := least(
    (v_views / 1000) * (v_rates->>'cents_per_1k_views')::int,
    (v_rates->>'view_pay_cap_cents')::int
  );

  v_base_owed := greatest(v_base_target - v_a.base_paid_cents, 0);
  v_view_owed := greatest(v_view_target - v_a.view_paid_cents, 0);

  if v_base_owed = 0 and v_view_owed = 0 then
    update public.assignments set paid_views = v_views
    where id = p_assignment and paid_views <> v_views;
    return jsonb_build_object('ok', true, 'paid_base_cents', 0, 'paid_view_cents', 0);
  end if;

  insert into public.company_billing (company_id) values (v_a.company_id)
  on conflict (company_id) do nothing;
  select credit_balance_cents into v_balance
  from public.company_billing where company_id = v_a.company_id for update;

  insert into public.creator_wallets (company_id, creator_id)
  values (v_a.company_id, v_a.creator_id)
  on conflict (company_id, creator_id) do nothing;

  -- Base first: it is the guaranteed part. Each part is all-or-nothing.
  if v_base_owed > 0 then
    v_debit := ceil(v_base_owed * (10000 + v_fee_bps) / 10000.0)::int;
    if v_balance >= v_debit then
      v_balance := v_balance - v_debit;
      insert into public.company_credit_ledger (
        company_id, kind, amount_cents, gross_cents, fee_cents,
        assignment_id, creator_id, note
      ) values (
        v_a.company_id, 'post_debit', -v_debit, v_base_owed, v_debit - v_base_owed,
        p_assignment, v_a.creator_id,
        case when v_format = 'photo_carousel' then 'Static post' else 'Video post' end
      );
      insert into public.wallet_ledger (
        company_id, creator_id, kind, amount_cents, post_id, assignment_id, pay_part, note
      ) values (
        v_a.company_id, v_a.creator_id, 'bounty_credit', v_base_owed, p_post_id,
        p_assignment, 'base',
        case when v_format = 'photo_carousel' then 'Static post' else 'Video post' end
      );
      v_paid_base := v_base_owed;
    else
      v_short := true;
    end if;
  end if;

  if v_view_owed > 0 and not v_short then
    v_debit := ceil(v_view_owed * (10000 + v_fee_bps) / 10000.0)::int;
    if v_balance >= v_debit then
      v_balance := v_balance - v_debit;
      insert into public.company_credit_ledger (
        company_id, kind, amount_cents, gross_cents, fee_cents,
        assignment_id, creator_id, note
      ) values (
        v_a.company_id, 'view_debit', -v_debit, v_view_owed, v_debit - v_view_owed,
        p_assignment, v_a.creator_id,
        'Views: ' || to_char(v_views, 'FM999,999,999')
      );
      insert into public.wallet_ledger (
        company_id, creator_id, kind, amount_cents, post_id, assignment_id, pay_part, note
      ) values (
        v_a.company_id, v_a.creator_id, 'bounty_credit', v_view_owed, p_post_id,
        p_assignment, 'views',
        'Views: ' || to_char(v_views, 'FM999,999,999')
      );
      v_paid_views := v_view_owed;
    else
      v_short := true;
    end if;
  end if;

  if v_paid_base + v_paid_views > 0 then
    update public.company_billing
    set credit_balance_cents = v_balance, updated_at = now()
    where company_id = v_a.company_id;

    update public.creator_wallets
    set available_cents = available_cents + v_paid_base + v_paid_views
    where company_id = v_a.company_id and creator_id = v_a.creator_id;
  end if;

  -- paid_views only advances when view pay is settled, so a shortfall is
  -- retried at the same count on the next poll.
  update public.assignments
  set base_paid_cents = base_paid_cents + v_paid_base,
      view_paid_cents = view_paid_cents + v_paid_views,
      paid_views = case when v_view_owed = v_paid_views then v_views else paid_views end,
      bounty_amount_cents = base_paid_cents + view_paid_cents + v_paid_base + v_paid_views,
      bounty_credited_at = coalesce(bounty_credited_at,
        case when v_paid_base + v_paid_views > 0 then now() end)
  where id = p_assignment;

  return jsonb_build_object(
    'ok', not v_short,
    'reason', case when v_short then 'insufficient_credits' end,
    'paid_base_cents', v_paid_base,
    'paid_view_cents', v_paid_views,
    'balance_after', v_balance,
    'creator_id', v_a.creator_id,
    'company_id', v_a.company_id
  );
end
$function$;
