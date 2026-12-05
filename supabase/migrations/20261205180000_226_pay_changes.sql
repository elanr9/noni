-- 226: pay changes. A company's pay can change without anyone being paid
-- on terms they did not sign.
--
--   1. Every post carries the pay it was handed in under. assignments.pay_terms
--      is stamped the moment a post is handed in for review, from the agreement
--      in force that day, and pay_assignment reads it. Before, pay was looked
--      up by company and creator, so a creator who signed new terms had their
--      older posts re-rated at the new numbers.
--   2. New terms carry a start date. One that is worse for the creator on any
--      line starts no sooner than 7 days after it is sent. A creator who signs
--      early keeps the old pay until the start date.
--   3. A creator stays in the campaign while the new agreement waits: it is a
--      row in agreement_updates, not a status change on their application.
--   4. Every creator has at least 7 days to sign. After that the old agreement
--      ends (ended_reason 'terms_changed') and no post is handed in until the
--      new one is signed. Posts already handed in keep their pay.
--   5. campaign_term_changes is the record of each change: who made it, the
--      numbers before and after, when it starts.
--   6. Noni can set any pay for a company from ops, without the floors a
--      company's own editor holds. A company asks for that in terms_requests.
--   7. The agreement text says all of this, and drops a pay line that is zero.

-- 1. Columns -----------------------------------------------------------------

alter table public.assignments
  add column if not exists pay_terms jsonb,
  add column if not exists agreement_id uuid;

comment on column public.assignments.pay_terms is
  'The pay numbers this post was handed in under. Stamped once, at the first hand in, never by a client.';
comment on column public.assignments.agreement_id is
  'The signed agreement in force when the post was handed in. Null for someone who manages the company and signed nothing.';

alter table public.marketplace_applications
  add column if not exists terms_from date;

comment on column public.marketplace_applications.terms_from is
  'The day the signed terms start paying. Null: the day of the signature.';

alter table public.signed_agreements
  add column if not exists pay_from date;

comment on column public.signed_agreements.pay_from is
  'Posts handed in on or after this day are paid under this agreement. Null: from the day it was signed.';

alter table public.signed_agreements drop constraint if exists signed_agreements_ended_reason_check;
alter table public.signed_agreements add constraint signed_agreements_ended_reason_check
  check (ended_reason in ('creator_left', 'company_removed', 'replaced', 'terms_changed'));

-- Noni can set pay under the floors a company's own editor holds (a campaign
-- that pays on views alone, say). The floors live in the functions now, and a
-- campaign Noni set that way keeps its pay until Noni changes it.
alter table public.marketplace_listings drop constraint if exists marketplace_listings_video_post_cents_check;
alter table public.marketplace_listings add constraint marketplace_listings_video_post_cents_check check (video_post_cents >= 0);
alter table public.marketplace_listings drop constraint if exists marketplace_listings_static_post_cents_check;
alter table public.marketplace_listings add constraint marketplace_listings_static_post_cents_check check (static_post_cents >= 0);
alter table public.marketplace_listings drop constraint if exists marketplace_listings_cents_per_1k_views_check;
alter table public.marketplace_listings add constraint marketplace_listings_cents_per_1k_views_check check (cents_per_1k_views >= 0);

alter table public.marketplace_listings
  add column if not exists terms_by_noni boolean not null default false;

comment on column public.marketplace_listings.terms_by_noni is
  'Noni set this campaign''s pay under the usual floors. The company''s editor leaves the pay alone; it asks Noni to change it.';

-- 2. The record of each change, and each creator's copy of it -------------------

-- Plain ids on purpose, like signed_agreements: the notice a creator was given
-- must outlive the campaign, the account and the company.
create table if not exists public.campaign_term_changes (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null,
  company_id uuid not null,
  changed_by uuid,
  via text not null default 'company' check (via in ('company', 'noni')),
  request_id uuid,
  before jsonb not null,
  after jsonb not null,
  lines jsonb not null default '[]'::jsonb,
  worse boolean not null default false,
  starts_on date not null,
  sign_by date not null,
  contract_version int,
  created_at timestamptz not null default now()
);

create index if not exists campaign_term_changes_listing on public.campaign_term_changes (listing_id, created_at desc);

alter table public.campaign_term_changes enable row level security;
drop policy if exists campaign_term_changes_read on public.campaign_term_changes;
create policy campaign_term_changes_read on public.campaign_term_changes
  for select to authenticated
  using (public.is_platform_admin() or (company_id = public.current_company_id() and public.is_campaign_manager()));
revoke all on public.campaign_term_changes from anon, authenticated;
grant select on public.campaign_term_changes to authenticated;

create table if not exists public.agreement_updates (
  id uuid primary key default gen_random_uuid(),
  change_id uuid not null,
  application_id uuid not null,
  listing_id uuid not null,
  company_id uuid not null,
  creator_id uuid not null,
  -- pending: sent, the old agreement still stands. overdue: the time to sign
  -- ran out and the old agreement ended; signing it lets them post again.
  status text not null default 'pending'
    check (status in ('pending', 'overdue', 'signed', 'superseded', 'cancelled')),
  contract_title text not null,
  contract_body text not null,
  contract_version int,
  contract_sha256 text not null,
  pay_terms jsonb not null,
  lines jsonb not null default '[]'::jsonb,
  worse boolean not null default false,
  starts_on date not null,
  sign_by date not null,
  sent_at timestamptz not null default now(),
  reminded_on date,
  overdue_at timestamptz,
  overdue_pushed_at timestamptz,
  signed_at timestamptz,
  signed_agreement_id uuid,
  updated_at timestamptz not null default now()
);

create unique index if not exists agreement_updates_one_open
  on public.agreement_updates (application_id) where status in ('pending', 'overdue');
create index if not exists agreement_updates_creator on public.agreement_updates (creator_id, status);
create index if not exists agreement_updates_change on public.agreement_updates (change_id);

alter table public.agreement_updates enable row level security;
drop policy if exists agreement_updates_read on public.agreement_updates;
create policy agreement_updates_read on public.agreement_updates
  for select to authenticated
  using (
    creator_id = auth.uid()
    or public.is_platform_admin()
    or (company_id = public.current_company_id() and public.is_campaign_manager())
  );
revoke all on public.agreement_updates from anon, authenticated;
grant select on public.agreement_updates to authenticated;

-- A company asks Noni for pay its own editor does not offer.
create table if not exists public.terms_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  listing_id uuid,
  requested_by uuid,
  body text not null check (length(trim(body)) between 2 and 2000),
  status text not null default 'open' check (status in ('open', 'done', 'declined')),
  reply text,
  handled_by uuid,
  handled_at timestamptz,
  change_id uuid,
  created_at timestamptz not null default now()
);

create unique index if not exists terms_requests_one_open on public.terms_requests (company_id) where status = 'open';

alter table public.terms_requests enable row level security;
drop policy if exists terms_requests_read on public.terms_requests;
create policy terms_requests_read on public.terms_requests
  for select to authenticated
  using (public.is_platform_admin() or (company_id = public.current_company_id() and public.is_campaign_manager()));
revoke all on public.terms_requests from anon, authenticated;
grant select on public.terms_requests to authenticated;

-- 3. Terms as numbers ----------------------------------------------------------

-- listing_pay_terms (migration 224) already carries posts a day and the days.

-- Everything a creator has to sign again for when it changes.
create or replace function public.listing_terms(l public.marketplace_listings)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select public.listing_pay_terms(l)
    || jsonb_build_object('extra', md5(coalesce(trim(l.extra_terms), '')));
$$;

revoke all on function public.listing_terms(public.marketplace_listings) from public, anon, authenticated;

-- The lines that differ between two sets of terms, each with the old and the
-- new value as read by a person and whether the creator is worse off by it.
create or replace function public.terms_lines(p_old jsonb, p_new jsonb)
returns jsonb
language plpgsql
stable
set search_path = public
as $$
declare
  v jsonb := '[]'::jsonb;
  o int;
  n int;
  o2 int;
  n2 int;
  v_old_views boolean;
  v_new_views boolean;
  posts text;
begin
  o := coalesce((p_old ->> 'video_post_cents')::int, 0);
  n := coalesce((p_new ->> 'video_post_cents')::int, 0);
  if o <> n then
    v := v || jsonb_build_object('key', 'video', 'label', 'A video',
      'from', public.cents_label(o), 'to', public.cents_label(n), 'worse', n < o);
  end if;

  o := coalesce((p_old ->> 'static_post_cents')::int, 0);
  n := coalesce((p_new ->> 'static_post_cents')::int, 0);
  if o <> n then
    v := v || jsonb_build_object('key', 'slideshow', 'label', 'A slideshow',
      'from', public.cents_label(o), 'to', public.cents_label(n), 'worse', n < o);
  end if;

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
    v := v || jsonb_build_object('key', 'days', 'label', 'Post days',
      'from', coalesce(nullif(public.post_days_label(array(select jsonb_array_elements_text(p_old -> 'post_days')::smallint)), ''), 'Every day'),
      'to', coalesce(nullif(public.post_days_label(array(select jsonb_array_elements_text(p_new -> 'post_days')::smallint)), ''), 'Every day'),
      'worse', true);
  end if;

  if p_old ? 'extra' and p_new ? 'extra' and (p_old ->> 'extra') <> (p_new ->> 'extra') then
    v := v || jsonb_build_object('key', 'extra', 'label', 'Company terms',
      'from', null, 'to', 'Changed', 'worse', true);
  end if;
  return v;
end;
$$;

revoke all on function public.terms_lines(jsonb, jsonb) from public, anon, authenticated;

-- 4. The agreement text -----------------------------------------------------------

create or replace function public.listing_contract(l public.marketplace_listings, p_company text)
returns text
language sql
immutable
set search_path = public
as $$
  select format(
$c$1. The work. The Creator makes short videos and posts for the Company from the briefs in Noni and posts them on the Creator's own accounts. The target is %1$s a day%4$s. The first post is due within %2$s days of signing.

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
      case when l.cents_per_1k_views > 0 and l.view_pay_cap_cents > 0 then
        'Views: ' || public.cents_label(l.cents_per_1k_views)
        || ' for every 1,000 views, TikTok and Instagram combined, in the 30 days after posting, up to '
        || public.cents_label(l.view_pay_cap_cents) || ' a post' end
    ),
    case when public.post_days_label(l.post_days) = '' then '' else ', ' || public.post_days_label(l.post_days) end
  ) || case when nullif(trim(coalesce(l.extra_terms, '')), '') is null then '' else
    E'\n\n16. Added by the Company. ' || trim(l.extra_terms)
    || E'\nWhere this section conflicts with sections 1 to 15, those sections apply.' end
  from (select case when coalesce(l.min_views, 0) > 0
      then 'once it is live and has ' || to_char(l.min_views, 'FM999,999,990') || ' views on TikTok or Instagram'
      else 'once it is live' end as paid_when) w;
$$;

-- A creator already in the campaign signs this copy. It says what it replaces
-- and from when it pays; the first post line belongs to a new creator only.
create or replace function public.update_contract(
  p_listing public.marketplace_listings, p_creator uuid, p_starts date, p_prior timestamptz
)
returns text
language sql
stable
set search_path = public
as $$
  select format(
    'This Creator Agreement is made on %1$s between %2$s ("the Company") and %3$s ("the Creator") for the campaign "%4$s". It replaces the agreement between them%5$s. It starts on %6$s, or on the day the Creator signs if that is later. Posts the Creator handed in for review before it starts are paid under the earlier agreement, and the rights the Creator gave in that content continue.',
    to_char(public.company_local_date(p_listing.company_id), 'FMMonth FMDD, YYYY'),
    coalesce(nullif(trim(c.name), ''), 'the Company'),
    coalesce(
      (select nullif(trim(g.legal_first_name || ' ' || g.legal_last_name), '')
         from public.creator_legal g where g.user_id = p_creator),
      nullif(trim(p.full_name), ''), 'the Creator'),
    coalesce(nullif(trim(p_listing.title), ''), c.name),
    case when p_prior is null then '' else ' signed on ' || to_char(p_prior, 'FMMonth FMDD, YYYY') end,
    to_char(p_starts, 'FMMonth FMDD, YYYY')
  ) || E'\n\n' || regexp_replace(trim(p_listing.contract_body), ' The first post is due within \d+ days of signing\.', '')
  from public.companies c
  left join public.profiles p on p.id = p_creator
  where c.id = p_listing.company_id;
$$;

revoke all on function public.update_contract(public.marketplace_listings, uuid, date, timestamptz) from public, anon, authenticated;

-- Every campaign carries the new standard text. Agreements already signed are
-- not touched: their copy is what was signed. Offers not signed yet follow.
update public.marketplace_listings l
set contract_body = public.listing_contract(l, c.name),
    contract_version = l.contract_version + 1,
    updated_at = now()
from public.companies c
where c.id = l.company_id
  and l.contract_body is distinct from public.listing_contract(l, c.name);

update public.marketplace_applications a
set contract_body = public.creator_contract(l, a.creator_id),
    contract_version = l.contract_version,
    updated_at = now()
from public.marketplace_listings l
where l.id = a.listing_id
  and a.status in ('offered', 'invited') and a.signed_at is null and a.contract_body is not null;

-- 5. Each post carries its pay ------------------------------------------------------

-- The agreement that pays a post handed in on p_day: the newest one that has
-- started by then. One that was replaced still counts for the days before its
-- replacement starts. Null when the creator has no agreement standing.
create or replace function public.agreement_on(p_company uuid, p_creator uuid, p_day date)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select s.id from public.signed_agreements s
      where s.company_id = p_company and s.creator_id = p_creator and s.pay_terms is not null
        and (s.ended_at is null or s.ended_reason = 'replaced')
        and coalesce(s.pay_from, (s.signed_at at time zone coalesce(
          (select nullif(trim(c.settings ->> 'timezone'), '') from public.companies c where c.id = p_company),
          'America/Chicago'))::date) <= p_day
      order by coalesce(s.pay_from, s.signed_at::date) desc, s.signed_at desc
      limit 1),
    live.id)
  from (
    select s.id from public.signed_agreements s
    where s.company_id = p_company and s.creator_id = p_creator and s.ended_at is null
    order by s.signed_at desc limit 1
  ) live;
$$;

revoke all on function public.agreement_on(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.agreement_on(uuid, uuid, date) to service_role;

create or replace function public.stamp_assignment_terms()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_terms jsonb;
begin
  if new.pay_terms is not null or new.status not in ('submitted', 'approved', 'posted') then
    return new;
  end if;
  v_id := public.agreement_on(new.company_id, new.creator_id, public.company_local_date(new.company_id));
  if v_id is not null then
    select s.pay_terms into v_terms from public.signed_agreements s where s.id = v_id;
  end if;
  new.agreement_id := v_id;
  -- Someone who manages the company and signed nothing is paid the campaign's numbers.
  new.pay_terms := public.company_pay_rates(new.company_id) || coalesce(v_terms, '{}'::jsonb);
  return new;
end;
$$;

-- Named to run after assignments_require_agreement.
drop trigger if exists assignments_stamp_terms on public.assignments;
create trigger assignments_stamp_terms
  before insert or update of status on public.assignments
  for each row execute function public.stamp_assignment_terms();

-- Posts handed in before this migration keep the pay they have been getting.
update public.assignments a
set pay_terms = public.assignment_pay_rates(a.company_id, a.creator_id)
where a.pay_terms is null and a.status in ('submitted', 'approved', 'posted');

CREATE OR REPLACE FUNCTION public.pay_assignment(p_assignment uuid, p_views integer, p_post_id uuid DEFAULT NULL::uuid, p_best_post_views integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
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
    when v_format = 'photo_carousel' then (v_rates->>'static_post_cents')::int
    else (v_rates->>'video_post_cents')::int end;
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
$$;

revoke all on function public.pay_assignment(uuid, integer, uuid, integer) from public, anon, authenticated;
grant execute on function public.pay_assignment(uuid, integer, uuid, integer) to service_role;

-- 6. A change to a campaign's terms ----------------------------------------------------

-- Called with the campaign as it was and as it now stands. Offers not signed
-- yet follow the new text. When the terms themselves moved, the change is put
-- on record and every creator who signed the old ones is sent the new
-- agreement, with the day it starts and the day they have to sign by.
create or replace function public.campaign_terms_changed(
  p_old public.marketplace_listings,
  p_new public.marketplace_listings,
  p_actor uuid,
  p_via text,
  p_start date,
  p_request uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company public.companies;
  v_before jsonb := public.listing_terms(p_old);
  v_after jsonb := public.listing_terms(p_new);
  v_today date := public.company_local_date(p_new.company_id);
  v_lines jsonb;
  v_worse boolean;
  v_min date;
  v_start date;
  v_by date;
  v_change uuid;
  v_app public.marketplace_applications;
  v_live public.signed_agreements;
  v_mine jsonb;
  v_my_start date;
  v_body text;
  v_update uuid;
begin
  if p_new.contract_body is distinct from p_old.contract_body
     or p_new.contract_title is distinct from p_old.contract_title
     or p_new.title is distinct from p_old.title then
    update public.marketplace_applications a
      set contract_title = p_new.contract_title,
          contract_body = public.creator_contract(p_new, a.creator_id),
          contract_version = p_new.contract_version,
          updated_at = now()
      where a.listing_id = p_new.id and a.status in ('offered', 'invited') and a.signed_at is null
        and a.contract_body is not null;
  end if;

  if v_before = v_after then
    return null;
  end if;

  select * into v_company from public.companies where id = p_new.company_id;
  v_lines := public.terms_lines(v_before, v_after);
  v_worse := exists (select 1 from jsonb_array_elements(v_lines) e where (e ->> 'worse')::boolean);
  -- Worse on any line: a week's notice. Better on every line: as soon as today.
  v_min := v_today + case when v_worse then 7 else 0 end;
  v_start := least(greatest(coalesce(p_start, v_min), v_min), v_today + 90);
  -- Everyone gets a week to sign, however soon it starts.
  v_by := greatest(v_start, v_today + 7);

  insert into public.campaign_term_changes (
    listing_id, company_id, changed_by, via, request_id, before, after, lines, worse,
    starts_on, sign_by, contract_version
  ) values (
    p_new.id, p_new.company_id, p_actor, coalesce(p_via, 'company'), p_request, v_before, v_after, v_lines, v_worse,
    v_start, v_by, p_new.contract_version
  ) returning id into v_change;

  for v_app in
    select a.* from public.marketplace_applications a
    where a.listing_id = p_new.id and a.status = 'accepted' and a.signed_at is not null
      and exists (
        select 1 from public.company_members m
        where m.company_id = a.company_id and m.profile_id = a.creator_id and m.removed_at is null)
    for update
  loop
    -- A newer change replaces one still waiting on this creator.
    update public.agreement_updates
      set status = 'superseded', updated_at = now()
      where application_id = v_app.id and status = 'pending';

    select * into v_live from public.signed_agreements s
      where s.company_id = v_app.company_id and s.creator_id = v_app.creator_id and s.ended_at is null
      order by s.signed_at desc limit 1;

    -- Against what this creator signed, not against the campaign: someone who
    -- never signed the last change sees the whole move.
    v_mine := public.terms_lines(v_before || coalesce(v_live.pay_terms, v_app.pay_terms, '{}'::jsonb), v_after);

    if exists (select 1 from public.agreement_updates u where u.application_id = v_app.id and u.status = 'overdue') then
      -- Their old agreement already ended: this one replaces the one they owe,
      -- and pays from the day they sign.
      update public.agreement_updates
        set status = 'superseded', updated_at = now()
        where application_id = v_app.id and status = 'overdue';
    elsif jsonb_array_length(v_mine) = 0 then
      -- The campaign is back on the terms this creator already has.
      continue;
    end if;
    -- With no agreement standing, the new one pays from the day it is signed.
    v_my_start := case when v_live.id is null then v_today else v_start end;

    v_body := public.update_contract(p_new, v_app.creator_id, v_my_start, v_app.signed_at);
    insert into public.agreement_updates (
      change_id, application_id, listing_id, company_id, creator_id, status,
      contract_title, contract_body, contract_version, contract_sha256, pay_terms,
      lines, worse, starts_on, sign_by, overdue_at
    ) values (
      v_change, v_app.id, p_new.id, p_new.company_id, v_app.creator_id,
      case when v_live.id is null then 'overdue' else 'pending' end,
      p_new.contract_title, v_body, p_new.contract_version,
      encode(sha256(convert_to(v_body, 'UTF8')), 'hex'),
      public.listing_pay_terms(p_new),
      v_mine,
      exists (select 1 from jsonb_array_elements(v_mine) e where (e ->> 'worse')::boolean),
      v_my_start,
      case when v_live.id is null then v_today else v_by end,
      case when v_live.id is null then now() end
    ) returning id into v_update;

    perform public.marketplace_notify(
      p_new.company_id, array[v_app.creator_id], 'marketplace_terms_changed',
      v_company.name || ' updated your agreement!',
      'Click here to sign the new one',
      'noni://creator/' || p_new.company_id || '/agreement/' || v_update,
      jsonb_build_object('listing_id', p_new.id, 'application_id', v_app.id, 'update_id', v_update)
    );
  end loop;
  return v_change;
end;
$$;

revoke all on function public.campaign_terms_changed(public.marketplace_listings, public.marketplace_listings, uuid, text, date, uuid) from public, anon, authenticated;

-- The campaign with a patch of terms laid over it. p_floors holds a company's
-- own editor to the pay floors; Noni sets any numbers.
create or replace function public.listing_with_terms(
  l public.marketplace_listings, p_patch jsonb, p_floors boolean
)
returns public.marketplace_listings
language plpgsql
stable
set search_path = public
as $$
declare
  v_min int;
begin
  -- Pay Noni set is not the company's to move.
  if p_floors and l.terms_by_noni then
    p_patch := p_patch - 'video_post_cents' - 'static_post_cents' - 'cents_per_1k_views' - 'view_pay_cap_cents' - 'min_views';
  end if;
  v_min := least(7, greatest(1, coalesce(nullif(p_patch ->> 'posts_per_day_min', '')::int, l.posts_per_day_min)));
  l.posts_per_day_max := least(7, greatest(v_min, coalesce(nullif(p_patch ->> 'posts_per_day_max', '')::int, l.posts_per_day_max)));
  l.posts_per_day_min := v_min;
  if jsonb_typeof(p_patch -> 'post_days') = 'array' then
    select coalesce(array_agg(distinct d order by d), l.post_days) into l.post_days
    from (select (v)::smallint as d from jsonb_array_elements_text(p_patch -> 'post_days') v where v ~ '^[0-6]$') x;
  end if;
  l.posts_per_week := least(50, v_min * cardinality(l.post_days));
  l.video_post_cents := greatest(case when p_floors then least(1000, l.video_post_cents) else 0 end, coalesce(nullif(p_patch ->> 'video_post_cents', '')::int, l.video_post_cents));
  l.static_post_cents := greatest(case when p_floors then least(500, l.static_post_cents) else 0 end, coalesce(nullif(p_patch ->> 'static_post_cents', '')::int, l.static_post_cents));
  l.cents_per_1k_views := greatest(case when p_floors then least(100, l.cents_per_1k_views) else 0 end, coalesce(nullif(p_patch ->> 'cents_per_1k_views', '')::int, l.cents_per_1k_views));
  l.view_pay_cap_cents := greatest(0, coalesce(nullif(p_patch ->> 'view_pay_cap_cents', '')::int, l.view_pay_cap_cents));
  l.min_views := greatest(0, coalesce(nullif(p_patch ->> 'min_views', '')::int, l.min_views));
  if p_patch ? 'extra_terms' then
    l.extra_terms := nullif(left(trim(p_patch ->> 'extra_terms'), 4000), '');
  end if;
  return l;
end;
$$;

revoke all on function public.listing_with_terms(public.marketplace_listings, jsonb, boolean) from public, anon, authenticated;

-- What saving this patch would do, before anything is saved: the lines that
-- move, how many creators sign again, and the days it can start on.
create or replace function public.terms_preview(p_listing_id uuid, p_patch jsonb, p_floors boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.marketplace_listings;
  v_new public.marketplace_listings;
  v_today date;
  v_lines jsonb;
  v_worse boolean;
  v_min date;
  v_start date;
  v_creators int;
begin
  select * into v_row from public.marketplace_listings where id = p_listing_id;
  if v_row.id is null then
    raise exception 'listing not found';
  end if;
  v_new := public.listing_with_terms(v_row, coalesce(p_patch, '{}'::jsonb), p_floors);
  v_today := public.company_local_date(v_row.company_id);
  v_lines := public.terms_lines(public.listing_terms(v_row), public.listing_terms(v_new));
  v_worse := exists (select 1 from jsonb_array_elements(v_lines) e where (e ->> 'worse')::boolean);
  v_min := v_today + case when v_worse then 7 else 0 end;
  v_start := least(greatest(coalesce(nullif(p_patch ->> 'terms_start', '')::date, v_min), v_min), v_today + 90);
  select count(*)::int into v_creators from public.marketplace_applications a
    where a.listing_id = v_row.id and a.status = 'accepted' and a.signed_at is not null
      and exists (
        select 1 from public.company_members m
        where m.company_id = a.company_id and m.profile_id = a.creator_id and m.removed_at is null);
  return jsonb_build_object(
    'lines', v_lines,
    'worse', v_worse,
    'creators', v_creators,
    'today', v_today,
    'min_start', v_min,
    'max_start', v_today + 90,
    'starts_on', v_start,
    'sign_by', greatest(v_start, v_today + 7)
  );
end;
$$;

revoke all on function public.terms_preview(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.terms_preview(uuid, jsonb, boolean) to service_role;

create or replace function public.campaign_terms_preview(p_listing_id uuid, p_patch jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_campaign_manager() or not exists (
    select 1 from public.marketplace_listings l
    where l.id = p_listing_id and l.company_id = public.current_company_id()
  ) then
    raise exception 'managers only' using errcode = '42501';
  end if;
  return public.terms_preview(p_listing_id, p_patch, true);
end;
$$;

revoke all on function public.campaign_terms_preview(uuid, jsonb) from public, anon;
grant execute on function public.campaign_terms_preview(uuid, jsonb) to authenticated;

-- Saving a campaign: the standing function, with the change handed to campaign_terms_changed.
CREATE OR REPLACE FUNCTION public.save_marketplace_listing(p_id uuid, p_patch jsonb)
 RETURNS marketplace_listings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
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
    p_patch := p_patch - 'video_post_cents' - 'static_post_cents' - 'cents_per_1k_views' - 'view_pay_cap_cents' - 'min_views';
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
    video_post_cents = greatest(least(1000, l.video_post_cents), coalesce(nullif(p_patch ->> 'video_post_cents', '')::int, l.video_post_cents)),
    static_post_cents = greatest(least(500, l.static_post_cents), coalesce(nullif(p_patch ->> 'static_post_cents', '')::int, l.static_post_cents)),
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
$$;

-- Noni sets a campaign's terms from ops: any numbers, no floors. The web
-- checks the platform admin and passes who it is. Service role only.
create or replace function public.ops_save_campaign_terms(
  p_listing_id uuid, p_terms jsonb, p_starts_on date, p_actor uuid, p_request_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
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
    cents_per_1k_views = v_new.cents_per_1k_views,
    view_pay_cap_cents = v_new.view_pay_cap_cents,
    min_views = v_new.min_views,
    extra_terms = v_new.extra_terms,
    terms_by_noni = v_new.video_post_cents < 1000 or v_new.static_post_cents < 500 or v_new.cents_per_1k_views < 100,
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
$$;

revoke all on function public.ops_save_campaign_terms(uuid, jsonb, date, uuid, uuid) from public, anon, authenticated;
grant execute on function public.ops_save_campaign_terms(uuid, jsonb, date, uuid, uuid) to service_role;

-- 7. The creator's side -------------------------------------------------------------------

-- New agreements waiting on this person, across every company they create for.
create or replace function public.my_agreement_updates()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', u.id,
    'company_id', u.company_id,
    'company_name', c.name,
    'logo_path', c.logo_path,
    'brand_color', l.brand_color,
    'listing_id', u.listing_id,
    'status', u.status,
    'contract_title', u.contract_title,
    'contract_body', u.contract_body,
    'pay_terms', u.pay_terms,
    'lines', u.lines,
    'worse', u.worse,
    'starts_on', u.starts_on,
    'sign_by', u.sign_by,
    'sent_at', u.sent_at,
    'legal_name', (select nullif(trim(g.legal_first_name || ' ' || g.legal_last_name), '')
       from public.creator_legal g where g.user_id = u.creator_id)
  ) order by (u.status = 'overdue') desc, u.sign_by, u.sent_at), '[]'::jsonb)
  from public.agreement_updates u
  join public.companies c on c.id = u.company_id
  left join public.marketplace_listings l on l.id = u.listing_id
  where u.creator_id = auth.uid() and u.status in ('pending', 'overdue')
    and exists (
      select 1 from public.company_members m
      where m.company_id = u.company_id and m.profile_id = u.creator_id and m.removed_at is null);
$$;

revoke all on function public.my_agreement_updates() from public, anon;
grant execute on function public.my_agreement_updates() to authenticated;

create or replace function public.sign_agreement_update(p_id uuid, p_signed_name text, p_signature text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_u public.agreement_updates;
  v_app public.marketplace_applications;
  v_legal public.creator_legal;
  v_legal_name text;
  v_name text := regexp_replace(trim(coalesce(p_signed_name, '')), '\s+', ' ', 'g');
  v_signature text := nullif(trim(coalesce(p_signature, '')), '');
  v_from date;
  v_signed uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select * into v_u from public.agreement_updates where id = p_id and creator_id = v_uid for update;
  if v_u.id is null then
    raise exception 'agreement not found';
  end if;
  if v_u.status = 'signed' then
    return jsonb_build_object('status', 'signed', 'pay_from', (
      select s.pay_from from public.signed_agreements s where s.id = v_u.signed_agreement_id));
  end if;
  if v_u.status not in ('pending', 'overdue') then
    raise exception 'A newer agreement replaced this one. Go back and open it.';
  end if;
  if not exists (
    select 1 from public.company_members m
    where m.company_id = v_u.company_id and m.profile_id = v_uid and m.removed_at is null
  ) then
    raise exception 'You are no longer in this campaign';
  end if;

  select * into v_legal from public.creator_legal where user_id = v_uid;
  if not public.creator_legal_ready(v_uid) then
    raise exception 'Add your legal details in the Noni app before you sign';
  end if;
  if length(v_name) < 3 or position(' ' in v_name) = 0 then
    raise exception 'Type your full legal name to sign';
  end if;
  v_legal_name := trim(v_legal.legal_first_name || ' ' || v_legal.legal_last_name);
  if public.signature_name_key(v_name) <> public.signature_name_key(v_legal_name) then
    raise exception 'Sign with your legal name: %', v_legal_name;
  end if;
  if v_signature is not null and (length(v_signature) < 12 or length(v_signature) > 24000 or v_signature !~ '^[ML0-9 .]+$') then
    raise exception 'Draw your signature again';
  end if;

  -- Never before the day it was sent for, never before today.
  v_from := greatest(v_u.starts_on, public.company_local_date(v_u.company_id));

  -- The working row takes the new text and signature; the archive trigger
  -- ends the copy it replaces and writes the new permanent one.
  update public.marketplace_applications
    set status = 'accepted',
        contract_title = v_u.contract_title, contract_body = v_u.contract_body,
        contract_version = v_u.contract_version, contract_sha256 = v_u.contract_sha256,
        signed_name = v_legal_name, signed_at = clock_timestamp(), signature_svg = v_signature,
        terms_from = v_from, updated_at = now()
    where id = v_u.application_id and creator_id = v_uid
    returning * into v_app;
  if v_app.id is null then
    raise exception 'agreement not found';
  end if;
  -- The row's pay is read from the campaign as it stands; it has to be what was shown.
  if v_app.pay_terms is distinct from v_u.pay_terms then
    raise exception 'A newer agreement replaced this one. Go back and open it.';
  end if;

  select s.id into v_signed from public.signed_agreements s
    where s.application_id = v_app.id and s.ended_at is null
    order by s.signed_at desc limit 1;

  update public.agreement_updates
    set status = 'signed', signed_at = now(), signed_agreement_id = v_signed, updated_at = now()
    where id = v_u.id;

  perform public.marketplace_notify(
    v_u.company_id, public.marketplace_manager_ids(v_u.company_id), 'marketplace_update_signed',
    public.creator_push_name(v_uid) || ' signed the new agreement!',
    'Click here to view ' || public.creator_push_pronoun(v_uid) || ' profile',
    'noni://manager/' || v_u.company_id || '/creator/' || v_uid,
    jsonb_build_object('listing_id', v_u.listing_id, 'application_id', v_app.id, 'creator_id', v_uid, 'update_id', v_u.id)
  );
  return jsonb_build_object('status', 'signed', 'pay_from', v_from);
end;
$$;

revoke all on function public.sign_agreement_update(uuid, text, text) from public, anon;
grant execute on function public.sign_agreement_update(uuid, text, text) to authenticated;

-- A first signature pays from the day it is made.
CREATE OR REPLACE FUNCTION public.sign_creator_agreement(p_application_id uuid, p_signed_name text, p_signature text DEFAULT NULL::text)
 RETURNS marketplace_applications
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  v_uid uuid := auth.uid();
  v_app public.marketplace_applications;
  v_listing public.marketplace_listings;
  v_profile public.profiles;
  v_cp public.creator_profiles;
  v_legal public.creator_legal;
  v_legal_name text;
  v_name text := regexp_replace(trim(coalesce(p_signed_name, '')), '\s+', ' ', 'g');
  v_start date;
  v_invited boolean;
  v_signature text := nullif(trim(coalesce(p_signature, '')), '');
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select * into v_app from public.marketplace_applications
    where id = p_application_id and creator_id = v_uid for update;
  if v_app.id is null then
    raise exception 'agreement not found';
  end if;
  if v_app.status = 'accepted' and v_app.signed_at is not null then
    return v_app;
  end if;
  if v_app.status not in ('offered', 'invited') then
    raise exception 'There is nothing to sign yet';
  end if;
  v_invited := v_app.status = 'invited';
  select * into v_listing from public.marketplace_listings where id = v_app.listing_id;
  select * into v_profile from public.profiles where id = v_uid;
  select * into v_cp from public.creator_profiles where user_id = v_uid;
  select * into v_legal from public.creator_legal where user_id = v_uid;

  if not public.creator_legal_ready(v_uid) then
    raise exception 'Add your legal details in the Noni app before you sign';
  end if;
  if v_cp.birth_year is null then
    raise exception 'Add your age to your profile before you sign';
  end if;
  if extract(year from now())::int - v_cp.birth_year < greatest(18, v_listing.min_age) then
    raise exception 'This campaign is for creators % and older', greatest(18, v_listing.min_age);
  end if;
  if length(v_name) < 3 or position(' ' in v_name) = 0 then
    raise exception 'Type your full legal name to sign';
  end if;
  -- The signature is the legal name on file, as the agreement names them.
  v_legal_name := trim(v_legal.legal_first_name || ' ' || v_legal.legal_last_name);
  if public.signature_name_key(v_name) <> public.signature_name_key(v_legal_name) then
    raise exception 'Sign with your legal name: %', v_legal_name;
  end if;
  v_name := v_legal_name;
  -- The drawn signature: SVG path data in a 320 by 120 box, nothing else.
  if v_signature is not null and (length(v_signature) < 12 or length(v_signature) > 24000 or v_signature !~ '^[ML0-9 .]+$') then
    raise exception 'Draw your signature again';
  end if;
  if v_app.contract_body is null or length(trim(v_app.contract_body)) < 40 then
    v_app.contract_body := public.creator_contract(v_listing, v_uid);
    v_app.contract_title := v_listing.contract_title;
    v_app.contract_version := v_listing.contract_version;
  end if;

  v_start := greatest(coalesce(v_app.start_date, current_date + v_listing.start_days), current_date);
  perform public.marketplace_join(v_app.company_id, v_uid);
  update public.marketplace_applications
    set status = 'accepted',
        contract_title = v_app.contract_title, contract_body = v_app.contract_body,
        contract_version = v_app.contract_version,
        contract_sha256 = encode(sha256(convert_to(v_app.contract_body, 'UTF8')), 'hex'),
        signed_name = v_name, signed_at = now(), signature_svg = v_signature,
        decided_by = coalesce(decided_by, invited_by), decided_at = coalesce(decided_at, now()),
        start_date = v_start, terms_from = null, updated_at = now()
    where id = v_app.id returning * into v_app;

  perform public.marketplace_notify(
    v_app.company_id, public.marketplace_manager_ids(v_app.company_id),
    case when v_invited then 'marketplace_invite_accepted' else 'marketplace_signed' end,
    public.creator_push_name(v_uid) || ' signed ' || public.creator_push_pronoun(v_uid) || ' agreement!',
    'Starting ' || to_char(v_start, 'FMMonth FMDD') || '. Click here to view ' || public.creator_push_pronoun(v_uid) || ' profile',
    'noni://manager/' || v_app.company_id || '/creator/' || v_uid,
    jsonb_build_object('listing_id', v_listing.id, 'application_id', v_app.id, 'creator_id', v_uid)
  );
  return v_app;
end;
$$;

-- The permanent copy keeps the day its pay starts.
CREATE OR REPLACE FUNCTION public.archive_signed_agreement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  v_id uuid;
begin
  if new.signed_at is null or new.contract_body is null or new.signed_name is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.signed_at is not distinct from old.signed_at then
    return new;
  end if;

  update public.signed_agreements
    set ended_at = new.signed_at, ended_reason = 'replaced'
    where company_id = new.company_id and creator_id = new.creator_id and ended_at is null;

  insert into public.signed_agreements (
    application_id, listing_id, company_id, creator_id,
    company_name, creator_name, campaign_title,
    contract_title, contract_body, contract_version, contract_sha256, pay_terms,
    signed_name, signature_svg, signed_ip, signed_user_agent, signed_at,
    company_signed_by, company_signed_name, company_signed_at, start_date, pay_from
  )
  select
    new.id, new.listing_id, new.company_id, new.creator_id,
    coalesce(nullif(trim(c.name), ''), 'Company'),
    (select nullif(trim(p.full_name), '') from public.profiles p where p.id = new.creator_id),
    (select l.title from public.marketplace_listings l where l.id = new.listing_id),
    coalesce(nullif(trim(new.contract_title), ''), 'Creator agreement'),
    new.contract_body, new.contract_version,
    encode(sha256(convert_to(new.contract_body, 'UTF8')), 'hex'),
    new.pay_terms,
    new.signed_name, new.signature_svg, new.signed_ip, new.signed_user_agent, new.signed_at,
    coalesce(new.decided_by, new.invited_by),
    (select nullif(trim(p.full_name), '') from public.profiles p where p.id = coalesce(new.decided_by, new.invited_by)),
    coalesce(new.decided_at, new.created_at),
    new.start_date,
    new.terms_from
  from public.companies c
  where c.id = new.company_id
  returning id into v_id;

  if v_id is not null then
    begin
      perform net.http_post(
        url := 'https://zdcmmzofnrdqbwexuqnm.supabase.co/functions/v1/agreement-signed',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
        ),
        body := jsonb_build_object('agreement_id', v_id),
        timeout_milliseconds := 10000
      );
    exception when others then
      raise warning 'agreement-signed email: %', sqlerrm;
    end;
  end if;
  return new;
end;
$$;

-- Leaving or being removed takes the waiting agreement with it.
create or replace function public.cancel_updates_on_removal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    update public.agreement_updates set status = 'cancelled', updated_at = now()
      where company_id = old.company_id and creator_id = old.profile_id and status in ('pending', 'overdue');
    return old;
  end if;
  if old.removed_at is null and new.removed_at is not null then
    update public.agreement_updates set status = 'cancelled', updated_at = now()
      where company_id = new.company_id and creator_id = new.profile_id and status in ('pending', 'overdue');
  end if;
  return new;
end;
$$;

drop trigger if exists company_members_cancel_updates on public.company_members;
create trigger company_members_cancel_updates
  after update of removed_at or delete on public.company_members
  for each row execute function public.cancel_updates_on_removal();

-- 8. Reminders and the deadline ------------------------------------------------------------

-- Runs every hour. The deadline is acted on at once, at any hour; pushes wait
-- for the daytime in the company's timezone.
create or replace function public.agreement_updates_sweep()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_u record;
  v_today date;
  v_hour int;
  v_ended int := 0;
  v_reminded int := 0;
begin
  for v_u in
    select u.*, c.name as company_name,
      coalesce(nullif(trim(c.settings ->> 'timezone'), ''), 'America/Chicago') as tz,
      split_part(public.creator_push_name(u.creator_id), ' ', 1) as first_name
    from public.agreement_updates u
    join public.companies c on c.id = u.company_id
    where u.status in ('pending', 'overdue')
    for update of u
  loop
    v_today := (now() at time zone v_u.tz)::date;
    v_hour := extract(hour from now() at time zone v_u.tz)::int;

    if v_u.status = 'pending' and v_today >= v_u.sign_by then
      -- Out of time: the agreement they signed ends, and with it handing in posts.
      update public.signed_agreements
        set ended_at = now(), ended_reason = 'terms_changed'
        where company_id = v_u.company_id and creator_id = v_u.creator_id and ended_at is null;
      update public.agreement_updates
        set status = 'overdue', overdue_at = now(), updated_at = now()
        where id = v_u.id;
      v_ended := v_ended + 1;
      v_u.status := 'overdue';
    end if;

    if v_hour < 9 or v_hour >= 20 then
      continue;
    end if;

    if v_u.status = 'overdue' and v_u.overdue_pushed_at is null then
      update public.agreement_updates set overdue_pushed_at = now() where id = v_u.id;
      perform public.marketplace_notify(
        v_u.company_id, array[v_u.creator_id], 'marketplace_terms_overdue',
        v_u.company_name || '''s new agreement is waiting on you!',
        'Click here to sign it and get back to posting',
        'noni://creator/' || v_u.company_id || '/agreement/' || v_u.id,
        jsonb_build_object('listing_id', v_u.listing_id, 'update_id', v_u.id)
      );
      perform public.marketplace_notify(
        v_u.company_id, public.marketplace_manager_ids(v_u.company_id), 'marketplace_update_unsigned',
        public.creator_push_name(v_u.creator_id) || ' hasn''t signed the new agreement!',
        'Click here to view ' || public.creator_push_pronoun(v_u.creator_id) || ' profile',
        'noni://manager/' || v_u.company_id || '/creator/' || v_u.creator_id,
        jsonb_build_object('listing_id', v_u.listing_id, 'creator_id', v_u.creator_id, 'update_id', v_u.id)
      );
    elsif v_u.status = 'pending' and (v_u.sign_by - v_today) in (3, 1)
       and v_u.reminded_on is distinct from v_today then
      update public.agreement_updates set reminded_on = v_today where id = v_u.id;
      perform public.marketplace_notify(
        v_u.company_id, array[v_u.creator_id], 'marketplace_terms_reminder',
        v_u.first_name || ', don''t forget your new ' || v_u.company_name || ' agreement!',
        'Click here to sign it before ' || to_char(v_u.sign_by, 'FMMonth FMDD'),
        'noni://creator/' || v_u.company_id || '/agreement/' || v_u.id,
        jsonb_build_object('listing_id', v_u.listing_id, 'update_id', v_u.id)
      );
      v_reminded := v_reminded + 1;
    end if;
  end loop;
  return jsonb_build_object('ended', v_ended, 'reminded', v_reminded);
end;
$$;

revoke all on function public.agreement_updates_sweep() from public, anon, authenticated;
grant execute on function public.agreement_updates_sweep() to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'noni-agreement-updates-hourly';
select cron.schedule('noni-agreement-updates-hourly', '2 * * * *', 'select public.agreement_updates_sweep();');

-- 9. The company's side ----------------------------------------------------------------------

-- Where the newest change stands: who signed, who has not.
create or replace function public.campaign_terms_status(p_listing_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_change public.campaign_term_changes;
  v_creators jsonb;
begin
  if auth.uid() is null or not public.is_campaign_manager() or not exists (
    select 1 from public.marketplace_listings l
    where l.id = p_listing_id and l.company_id = public.current_company_id()
  ) then
    raise exception 'managers only' using errcode = '42501';
  end if;
  -- The newest change someone still has to sign; else the newest change.
  select c.* into v_change from public.campaign_term_changes c
    where c.listing_id = p_listing_id
    order by exists (
      select 1 from public.agreement_updates u where u.change_id = c.id and u.status in ('pending', 'overdue')
    ) desc, c.created_at desc
    limit 1;
  if v_change.id is null then
    return jsonb_build_object('change', null, 'creators', '[]'::jsonb, 'request', (
      select to_jsonb(r) from public.terms_requests r
      where r.company_id = public.current_company_id() order by r.created_at desc limit 1));
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'update_id', u.id,
    'creator_id', u.creator_id,
    'name', public.creator_push_name(u.creator_id),
    'avatar_path', (select p.avatar_path from public.profiles p where p.id = u.creator_id),
    'status', u.status,
    'signed_at', u.signed_at,
    'sign_by', u.sign_by
  ) order by (u.status = 'signed'), u.sent_at), '[]'::jsonb)
  into v_creators
  from public.agreement_updates u
  where u.change_id = v_change.id and u.status in ('pending', 'overdue', 'signed');
  return jsonb_build_object(
    'change', jsonb_build_object(
      'id', v_change.id, 'lines', v_change.lines, 'worse', v_change.worse, 'via', v_change.via,
      'starts_on', v_change.starts_on, 'sign_by', v_change.sign_by, 'created_at', v_change.created_at),
    'creators', v_creators,
    'request', (
      select to_jsonb(r) from public.terms_requests r
      where r.company_id = public.current_company_id() order by r.created_at desc limit 1)
  );
end;
$$;

revoke all on function public.campaign_terms_status(uuid) from public, anon;
grant execute on function public.campaign_terms_status(uuid) to authenticated;

-- A nudge from the company to everyone who has not signed. Once a day each.
create or replace function public.remind_agreement_updates(p_change_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_u record;
  v_today date;
  v_n int := 0;
begin
  if auth.uid() is null or not public.is_campaign_manager() then
    raise exception 'managers only' using errcode = '42501';
  end if;
  for v_u in
    select u.*, c.name as company_name,
      split_part(public.creator_push_name(u.creator_id), ' ', 1) as first_name
    from public.agreement_updates u
    join public.companies c on c.id = u.company_id
    where u.change_id = p_change_id and u.company_id = public.current_company_id()
      and u.status in ('pending', 'overdue')
    for update of u
  loop
    v_today := public.company_local_date(v_u.company_id);
    if v_u.reminded_on is not distinct from v_today then
      continue;
    end if;
    update public.agreement_updates set reminded_on = v_today where id = v_u.id;
    if v_u.status = 'overdue' then
      perform public.marketplace_notify(
        v_u.company_id, array[v_u.creator_id], 'marketplace_terms_overdue',
        v_u.company_name || '''s new agreement is waiting on you!',
        'Click here to sign it and get back to posting',
        'noni://creator/' || v_u.company_id || '/agreement/' || v_u.id,
        jsonb_build_object('listing_id', v_u.listing_id, 'update_id', v_u.id)
      );
    else
      perform public.marketplace_notify(
        v_u.company_id, array[v_u.creator_id], 'marketplace_terms_reminder',
        v_u.first_name || ', don''t forget your new ' || v_u.company_name || ' agreement!',
        'Click here to sign it before ' || to_char(v_u.sign_by, 'FMMonth FMDD'),
        'noni://creator/' || v_u.company_id || '/agreement/' || v_u.id,
        jsonb_build_object('listing_id', v_u.listing_id, 'update_id', v_u.id)
      );
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

revoke all on function public.remind_agreement_updates(uuid) from public, anon;
grant execute on function public.remind_agreement_updates(uuid) to authenticated;

-- A company asks Noni for pay its editor does not offer. One open ask at a
-- time: asking again rewrites it.
create or replace function public.request_terms_change(p_body text)
returns public.terms_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company uuid := public.current_company_id();
  v_body text := left(trim(coalesce(p_body, '')), 2000);
  v_row public.terms_requests;
begin
  if auth.uid() is null or v_company is null or not public.is_campaign_manager() then
    raise exception 'managers only' using errcode = '42501';
  end if;
  if length(v_body) < 2 then
    raise exception 'Say what you want to change';
  end if;
  update public.terms_requests set body = v_body, requested_by = auth.uid(), created_at = now()
    where company_id = v_company and status = 'open'
    returning * into v_row;
  if v_row.id is null then
    insert into public.terms_requests (company_id, listing_id, requested_by, body)
    values (
      v_company,
      (select l.id from public.marketplace_listings l where l.company_id = v_company
        order by (l.status = 'open') desc, l.created_at limit 1),
      auth.uid(), v_body
    ) returning * into v_row;
  end if;
  return v_row;
end;
$$;

revoke all on function public.request_terms_change(text) from public, anon;
grant execute on function public.request_terms_change(text) to authenticated;

-- Emails the founders, the way a Scout request does.
create or replace function public.notify_terms_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform net.http_post(
    url := 'https://zdcmmzofnrdqbwexuqnm.supabase.co/functions/v1/notify-lead',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := jsonb_build_object('terms_request_id', new.id),
    timeout_milliseconds := 10000
  );
  return new;
exception when others then
  return new;
end;
$$;

revoke all on function public.notify_terms_request() from public, anon, authenticated;

drop trigger if exists terms_requests_notify on public.terms_requests;
create trigger terms_requests_notify
  after insert or update of body on public.terms_requests
  for each row execute function public.notify_terms_request();

-- Noni answers an ask without changing anything. Service role only.
create or replace function public.ops_close_terms_request(p_id uuid, p_actor uuid, p_reply text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_r public.terms_requests;
begin
  update public.terms_requests
    set status = 'declined', reply = nullif(left(trim(coalesce(p_reply, '')), 1000), ''),
        handled_by = p_actor, handled_at = now()
    where id = p_id and status = 'open'
    returning * into v_r;
  if v_r.id is not null then
    perform public.marketplace_notify(
      v_r.company_id, public.marketplace_manager_ids(v_r.company_id), 'terms_request_answered',
      'Noni answered your pay request!',
      'Click here to view your campaign',
      'noni://manager/' || v_r.company_id || '/market',
      jsonb_build_object('request_id', v_r.id)
    );
  end if;
end;
$$;

revoke all on function public.ops_close_terms_request(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.ops_close_terms_request(uuid, uuid, text) to service_role;
