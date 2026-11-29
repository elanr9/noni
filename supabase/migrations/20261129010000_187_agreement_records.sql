-- 187: the agreement holds up. Every hole a company or a creator could fall
-- through is closed here.
--
--   1. signed_agreements: a permanent copy of every signature. The working
--      row on marketplace_applications is overwritten by a re-invite or a
--      re-apply and is deleted with the creator's account, which took the
--      company's proof of its content licence with it. The copy here is
--      written once, cannot be changed or deleted, and outlives the account.
--   2. A signed row cannot be edited while its signature stands.
--   3. Pay follows the signed terms. Each agreement carries the pay numbers
--      it was written from, and pay_assignment reads them. A company that
--      changes a campaign's terms sends every signed creator a new agreement;
--      the old one pays until the new one is signed.
--   4. The standard terms are fixed. A company adds its own section under
--      them (extra_terms) and can no longer rewrite or delete the rest.
--   5. The agreement names the creator by legal name, and the signature must
--      be that name.
--   6. Nobody posts for a company without a signed agreement, however they
--      joined. A company with no campaign yet gets one written on the spot.
--   7. Leaving or being removed ends the agreement on record; coming back
--      means signing again.
--   8. terms_acceptances: who accepted the Noni Terms, which version, when
--      and from where.
--   9. The agreement text: who owes the pay, what Noni is and is not, what
--      each side answers for, how each side signs.

-- 1. Columns -----------------------------------------------------------------

alter table public.marketplace_listings
  add column if not exists extra_terms text;

comment on column public.marketplace_listings.extra_terms is
  'The company''s own section, added under the standard terms. The standard terms win where they conflict.';

alter table public.marketplace_applications
  add column if not exists pay_terms jsonb;

comment on column public.marketplace_applications.pay_terms is
  'The pay numbers this creator''s agreement was written from. Set with the agreement text, never by a client.';

-- 2. The terms ---------------------------------------------------------------

create or replace function public.listing_pay_terms(l public.marketplace_listings)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select jsonb_build_object(
    'video_post_cents', l.video_post_cents,
    'static_post_cents', l.static_post_cents,
    'cents_per_1k_views', l.cents_per_1k_views,
    'view_pay_cap_cents', l.view_pay_cap_cents,
    'min_views', l.min_views
  );
$$;

revoke all on function public.listing_pay_terms(public.marketplace_listings) from public, anon, authenticated;

create or replace function public.listing_contract(l public.marketplace_listings, p_company text)
returns text
language sql
immutable
set search_path = public
as $$
  select format(
$c$1. The work. The Creator makes short videos and posts for the Company from the briefs in Noni and posts them on the Creator's own accounts. The target is %1$s a day. The first post is due within %2$s days of signing.

2. Pay. The Company pays the Creator through Noni.
Video: %3$s %7$s
Slideshow: %4$s %7$s
Views: %5$s for every 1,000 views, TikTok and Instagram combined, in the 30 days after posting, up to %6$s a post
Payout: every Sunday to the Creator's bank, once the Creator's payout setup is done
Only posts approved in Noni are paid. A slideshow is paid once the Company approves its music. Drafts and unpublished posts are not paid. A post that is deleted, made private or taken down by the platform within 30 days of posting is not paid. Expenses are not reimbursed. Noni counts the views and its count sets the pay. Pay comes from the budget the Company holds in Noni. These pay terms stay as signed until the Creator signs a new agreement.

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

13. Ending it. Either side can end this agreement at any time in Noni: the Company by removing the Creator, the Creator by leaving the campaign. Posts approved before it ends are still paid, and sections 4, 5, 7 and 9 stay.

14. Whole agreement. This is the whole agreement between the Company and the Creator for this campaign. It changes only by a new agreement signed in Noni. The Noni Terms of Service apply to each side's use of Noni.

15. Signing. Both sides agree to sign and receive this agreement electronically. The Company signs by accepting or inviting the Creator in Noni. The Creator signs by typing the Creator's full legal name and tapping Sign, which has the same effect as a handwritten signature. Each side can open and save the signed copy in Noni at any time.$c$,
    case when l.posts_per_day_max > l.posts_per_day_min
      then l.posts_per_day_min || ' to ' || l.posts_per_day_max || ' posts'
      when l.posts_per_day_min = 1 then '1 post' else l.posts_per_day_min || ' posts' end,
    greatest(1, coalesce(l.start_days, 3)),
    public.cents_label(l.video_post_cents),
    public.cents_label(l.static_post_cents),
    public.cents_label(l.cents_per_1k_views),
    public.cents_label(l.view_pay_cap_cents),
    case when coalesce(l.min_views, 0) > 0
      then 'once it is live and has ' || to_char(l.min_views, 'FM999,999,990') || ' views on TikTok or Instagram'
      else 'once it is live' end
  ) || case when nullif(trim(coalesce(l.extra_terms, '')), '') is null then '' else
    E'\n\n16. Added by the Company. ' || trim(l.extra_terms)
    || E'\nWhere this section conflicts with sections 1 to 15, those sections apply.' end;
$$;

-- Every campaign carries the standard terms from here on. Text a company
-- typed over them is kept as its own section.
update public.marketplace_listings l
set extra_terms = nullif(left(trim(l.contract_body), 4000), '')
from public.companies c
where c.id = l.company_id
  and length(trim(l.contract_body)) >= 40
  and l.contract_body not like '1. The work. The Creator makes short videos%';

update public.marketplace_listings l
set contract_body = public.listing_contract(l, c.name),
    contract_version = l.contract_version + 1,
    updated_at = now()
from public.companies c
where c.id = l.company_id
  and l.contract_body is distinct from public.listing_contract(l, c.name);

-- The creator's own copy opens with both names. The creator is named by
-- legal name once it is on file.
create or replace function public.creator_contract(p_listing public.marketplace_listings, p_creator uuid)
returns text
language sql
stable
set search_path = public
as $$
  select format(
    'This Creator Agreement is made on %1$s between %2$s ("the Company") and %3$s ("the Creator") for the campaign "%4$s". It starts the day the Creator signs.',
    to_char(public.company_local_date(p_listing.company_id), 'FMMonth FMDD, YYYY'),
    coalesce(nullif(trim(c.name), ''), 'the Company'),
    coalesce(
      (select nullif(trim(g.legal_first_name || ' ' || g.legal_last_name), '')
         from public.creator_legal g where g.user_id = p_creator),
      nullif(trim(p.full_name), ''), 'the Creator'),
    coalesce(nullif(trim(p_listing.title), ''), c.name)
  ) || E'\n\n' || trim(p_listing.contract_body)
  from public.companies c
  left join public.profiles p on p.id = p_creator
  where c.id = p_listing.company_id;
$$;

revoke all on function public.creator_contract(public.marketplace_listings, uuid) from public, anon, authenticated;

-- 3. The permanent copy --------------------------------------------------------

create table if not exists public.signed_agreements (
  id uuid primary key default gen_random_uuid(),
  -- Plain ids on purpose: this row must outlive the application, the creator's
  -- account and the company.
  application_id uuid not null,
  listing_id uuid,
  company_id uuid not null,
  creator_id uuid not null,
  company_name text not null,
  creator_name text,
  campaign_title text,
  contract_title text not null,
  contract_body text not null,
  contract_version int,
  contract_sha256 text not null,
  pay_terms jsonb,
  signed_name text not null,
  signature_svg text,
  signed_ip text,
  signed_user_agent text,
  signed_at timestamptz not null,
  -- The company's side: who accepted or invited, and when.
  company_signed_by uuid,
  company_signed_name text,
  company_signed_at timestamptz,
  start_date date,
  ended_at timestamptz,
  ended_reason text check (ended_reason in ('creator_left', 'company_removed', 'replaced')),
  created_at timestamptz not null default now()
);

create index if not exists signed_agreements_pair on public.signed_agreements (company_id, creator_id, signed_at desc);
create index if not exists signed_agreements_application on public.signed_agreements (application_id, signed_at desc);

alter table public.signed_agreements enable row level security;

drop policy if exists signed_agreements_read on public.signed_agreements;
create policy signed_agreements_read on public.signed_agreements
  for select to authenticated
  using (
    creator_id = auth.uid()
    or public.is_platform_admin()
    or (company_id = public.current_company_id() and public.is_campaign_manager())
  );

revoke all on public.signed_agreements from anon, authenticated;
grant select on public.signed_agreements to authenticated;

-- Written once. Only the end of the agreement is ever added, once.
create or replace function public.signed_agreements_lock()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'A signed agreement is kept for good';
  end if;
  if old.ended_at is not null
     or (to_jsonb(new) - 'ended_at' - 'ended_reason') is distinct from (to_jsonb(old) - 'ended_at' - 'ended_reason') then
    raise exception 'A signed agreement cannot be changed';
  end if;
  return new;
end;
$$;

drop trigger if exists signed_agreements_lock on public.signed_agreements;
create trigger signed_agreements_lock
  before update or delete on public.signed_agreements
  for each row execute function public.signed_agreements_lock();

-- 4. The working row: pay terms ride with the text, and a signature locks both --

create or replace function public.marketplace_applications_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_listing public.marketplace_listings;
begin
  if tg_op = 'UPDATE' and old.signed_at is not null and new.signed_at is not distinct from old.signed_at then
    if new.contract_body is distinct from old.contract_body
       or new.contract_title is distinct from old.contract_title
       or new.contract_version is distinct from old.contract_version
       or new.contract_sha256 is distinct from old.contract_sha256
       or new.signed_name is distinct from old.signed_name
       or new.signature_svg is distinct from old.signature_svg
       or new.signed_ip is distinct from old.signed_ip
       or new.signed_user_agent is distinct from old.signed_user_agent
       or new.pay_terms is distinct from old.pay_terms then
      raise exception 'A signed agreement cannot be changed';
    end if;
    return new;
  end if;

  if new.contract_body is null then
    new.pay_terms := null;
  elsif tg_op = 'INSERT' or new.contract_body is distinct from old.contract_body or new.pay_terms is null then
    select * into v_listing from public.marketplace_listings where id = new.listing_id;
    new.pay_terms := public.listing_pay_terms(v_listing);
    new.contract_sha256 := encode(sha256(convert_to(new.contract_body, 'UTF8')), 'hex');
  end if;
  return new;
end;
$$;

-- Named to run before the legal check and the signature stamp.
drop trigger if exists marketplace_applications_a_guard on public.marketplace_applications;
create trigger marketplace_applications_a_guard
  before insert or update on public.marketplace_applications
  for each row execute function public.marketplace_applications_guard();

-- Every new signature goes to the permanent copy; the one it replaces ends.
create or replace function public.archive_signed_agreement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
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
    company_signed_by, company_signed_name, company_signed_at, start_date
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
    new.start_date
  from public.companies c
  where c.id = new.company_id;
  return new;
end;
$$;

drop trigger if exists marketplace_applications_archive on public.marketplace_applications;
create trigger marketplace_applications_archive
  after insert or update on public.marketplace_applications
  for each row execute function public.archive_signed_agreement();

-- Signatures from before this migration.
insert into public.signed_agreements (
  application_id, listing_id, company_id, creator_id, company_name, creator_name, campaign_title,
  contract_title, contract_body, contract_version, contract_sha256, pay_terms,
  signed_name, signature_svg, signed_ip, signed_user_agent, signed_at,
  company_signed_by, company_signed_name, company_signed_at, start_date
)
select
  a.id, a.listing_id, a.company_id, a.creator_id, coalesce(nullif(trim(c.name), ''), 'Company'),
  nullif(trim(p.full_name), ''), l.title,
  coalesce(nullif(trim(a.contract_title), ''), 'Creator agreement'), a.contract_body, a.contract_version,
  encode(sha256(convert_to(a.contract_body, 'UTF8')), 'hex'), public.listing_pay_terms(l),
  a.signed_name, a.signature_svg, a.signed_ip, a.signed_user_agent, a.signed_at,
  coalesce(a.decided_by, a.invited_by), d.full_name, coalesce(a.decided_at, a.created_at), a.start_date
from public.marketplace_applications a
join public.companies c on c.id = a.company_id
join public.marketplace_listings l on l.id = a.listing_id
left join public.profiles p on p.id = a.creator_id
left join public.profiles d on d.id = coalesce(a.decided_by, a.invited_by)
where a.signed_at is not null and a.contract_body is not null and a.signed_name is not null
  and not exists (select 1 from public.signed_agreements s where s.application_id = a.id);

/** True while this creator has a signed agreement with this company that has not ended. */
create or replace function public.has_signed_agreement(p_company uuid, p_creator uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.signed_agreements s
    where s.company_id = p_company and s.creator_id = p_creator and s.ended_at is null
  );
$$;

revoke all on function public.has_signed_agreement(uuid, uuid) from public, anon, authenticated;
grant execute on function public.has_signed_agreement(uuid, uuid) to service_role;

-- 5. Pay follows the signed terms -----------------------------------------------

create or replace function public.assignment_pay_rates(p_company uuid, p_creator uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public.company_pay_rates(p_company) || coalesce((
    select s.pay_terms from public.signed_agreements s
    where s.company_id = p_company and s.creator_id = p_creator
      and s.pay_terms is not null
    -- An ended agreement still sets the pay for the posts made under it.
    order by (s.ended_at is null) desc, s.signed_at desc
    limit 1
  ), '{}'::jsonb);
$$;

revoke all on function public.assignment_pay_rates(uuid, uuid) from public, anon, authenticated;
grant execute on function public.assignment_pay_rates(uuid, uuid) to service_role;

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
  -- The terms this creator signed; the campaign's numbers when they manage the
  -- company themselves and signed nothing.
  v_rates := public.assignment_pay_rates(v_a.company_id, v_a.creator_id);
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

-- 6. Saving a campaign: fixed terms, the company's own section, new terms re-signed

create or replace function public.save_marketplace_listing(p_id uuid, p_patch jsonb)
returns public.marketplace_listings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company_id uuid := public.current_company_id();
  v_company public.companies;
  v_row public.marketplace_listings;
  v_status text;
  v_before text;
  v_body text;
  v_day_min int;
  v_day_max int;
  v_app public.marketplace_applications;
begin
  if auth.uid() is null or v_company_id is null or not public.is_campaign_manager() then
    raise exception 'managers only' using errcode = '42501';
  end if;
  select * into v_company from public.companies where id = v_company_id;

  if p_id is null then
    insert into public.marketplace_listings (company_id, title, created_by, brand_color)
    values (
      v_company_id,
      coalesce(nullif(trim(p_patch ->> 'title'), ''), v_company.name || ' creators'),
      auth.uid(),
      public.listing_color(v_company.name)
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

  v_status := coalesce(nullif(p_patch ->> 'status', ''), v_row.status);
  if v_status not in ('draft', 'open', 'paused', 'closed') then
    raise exception 'unknown status';
  end if;
  v_day_min := least(7, greatest(1, coalesce(nullif(p_patch ->> 'posts_per_day_min', '')::int, v_row.posts_per_day_min)));
  v_day_max := least(7, greatest(v_day_min, coalesce(nullif(p_patch ->> 'posts_per_day_max', '')::int, v_row.posts_per_day_max)));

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
    posts_per_week = least(50, v_day_min * 7),
    video_post_cents = greatest(1000, coalesce(nullif(p_patch ->> 'video_post_cents', '')::int, l.video_post_cents)),
    static_post_cents = greatest(500, coalesce(nullif(p_patch ->> 'static_post_cents', '')::int, l.static_post_cents)),
    cents_per_1k_views = greatest(100, coalesce(nullif(p_patch ->> 'cents_per_1k_views', '')::int, l.cents_per_1k_views)),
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

  if p_id is not null and v_row.contract_body is distinct from v_before then
    -- Agreements still waiting on a signature follow the new terms.
    update public.marketplace_applications a
      set contract_title = v_row.contract_title,
          contract_body = public.creator_contract(v_row, a.creator_id),
          contract_version = v_row.contract_version,
          updated_at = now()
      where a.listing_id = v_row.id and a.status in ('offered', 'invited') and a.signed_at is null
        and a.contract_body is not null;

    -- Creators who signed the old terms get the new agreement to sign. Their
    -- signed copy stays in signed_agreements and keeps paying until they do.
    for v_app in
      select a.* from public.marketplace_applications a
      where a.listing_id = v_row.id and a.status = 'accepted' and a.signed_at is not null
        and exists (
          select 1 from public.company_members m
          where m.company_id = a.company_id and m.profile_id = a.creator_id
            and m.removed_at is null and m.role = 'creator')
      for update
    loop
      update public.marketplace_applications
        set status = 'offered',
            contract_title = v_row.contract_title,
            contract_body = public.creator_contract(v_row, v_app.creator_id),
            contract_version = v_row.contract_version,
            signed_name = null, signed_at = null,
            decided_by = auth.uid(), decided_at = now(),
            updated_at = now()
        where id = v_app.id;
      perform public.marketplace_notify(
        v_row.company_id, array[v_app.creator_id], 'marketplace_terms_changed',
        v_company.name || ' changed the terms',
        'Sign your new agreement.',
        'noni://creator/' || v_row.company_id || '/market/' || v_row.id,
        jsonb_build_object('listing_id', v_row.id, 'application_id', v_app.id)
      );
    end loop;
  end if;
  return v_row;
end;
$$;

-- 7. Signing: the legal name, nothing else -----------------------------------------

create or replace function public.signature_name_key(p_name text)
returns text
language sql
immutable
set search_path = public
as $$
  select lower(trim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[.,''’`\-]', ' ', 'g'), '\s+', ' ', 'g')));
$$;

create or replace function public.sign_creator_agreement(p_application_id uuid, p_signed_name text, p_signature text default null)
returns public.marketplace_applications
language plpgsql
security definer
set search_path = public
as $$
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
        start_date = v_start, updated_at = now()
    where id = v_app.id returning * into v_app;

  perform public.marketplace_notify(
    v_app.company_id, public.marketplace_manager_ids(v_app.company_id),
    case when v_invited then 'marketplace_invite_accepted' else 'marketplace_signed' end,
    coalesce(v_profile.full_name, 'A creator') || ' signed',
    'They start ' || to_char(v_start, 'FMMonth FMDD') || '.',
    'noni://manager/' || v_app.company_id || '/creator/' || v_uid,
    jsonb_build_object('listing_id', v_listing.id, 'application_id', v_app.id, 'creator_id', v_uid)
  );
  return v_app;
end;
$$;

-- Legal details given or corrected after an agreement was written: the
-- agreements still waiting on this creator are rewritten with the legal name.
create or replace function public.refresh_unsigned_agreements()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.marketplace_applications a
    set contract_body = public.creator_contract(l, a.creator_id), updated_at = now()
    from public.marketplace_listings l
    where l.id = a.listing_id and a.creator_id = new.user_id
      and a.status in ('offered', 'invited') and a.signed_at is null and a.contract_body is not null;
  return new;
end;
$$;

drop trigger if exists creator_legal_refresh_agreements on public.creator_legal;
create trigger creator_legal_refresh_agreements
  after insert or update of legal_first_name, legal_last_name on public.creator_legal
  for each row execute function public.refresh_unsigned_agreements();

-- 8. Everyone signs, and there is always something to sign -------------------------

create or replace function public.my_campaign_setup(p_company_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_full boolean;
  v_app public.marketplace_applications;
  v_listing uuid;
  v_cp public.creator_profiles;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select m.role into v_role from public.company_members m
    where m.company_id = p_company_id and m.profile_id = v_uid and m.removed_at is null;
  v_full := v_role = 'creator';
  select * into v_cp from public.creator_profiles where user_id = v_uid;

  if v_full then
    select * into v_app from public.marketplace_applications a
      where a.company_id = p_company_id and a.creator_id = v_uid
        and a.status in ('accepted', 'offered', 'invited')
      order by (a.status = 'accepted' and a.signed_at is not null) desc, a.updated_at desc
      limit 1;
    select l.id into v_listing from public.marketplace_listings l
      where l.company_id = p_company_id and length(trim(coalesce(l.contract_body, ''))) >= 40
      order by (l.status = 'open') desc, l.created_at
      limit 1;
  end if;

  return jsonb_build_object(
    'full', coalesce(v_full, false),
    'profile_ready', v_cp.birth_year is not null
      and (nullif(trim(coalesce(v_cp.tiktok, '')), '') is not null
        or nullif(trim(coalesce(v_cp.instagram, '')), '') is not null),
    'legal_ready', public.creator_legal_ready(v_uid),
    'agreement', case
      when not coalesce(v_full, false) then 'none'
      when v_app.status = 'accepted' and v_app.signed_at is not null then 'signed'
      -- Every creator signs. start_campaign_agreement writes the campaign
      -- when the company has none yet.
      else 'to_sign'
    end,
    'application_id', v_app.id,
    'listing_id', coalesce(v_app.listing_id, v_listing)
  );
end;
$$;

create or replace function public.start_campaign_agreement(p_company_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_app public.marketplace_applications;
  v_listing public.marketplace_listings;
  v_company public.companies;
  v_body text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.company_members m
    where m.company_id = p_company_id and m.profile_id = v_uid
      and m.removed_at is null and m.role = 'creator'
  ) then
    raise exception 'You are not a creator in this campaign';
  end if;

  select * into v_app from public.marketplace_applications a
    where a.company_id = p_company_id and a.creator_id = v_uid
      and a.status in ('accepted', 'offered', 'invited')
    order by (a.status = 'accepted' and a.signed_at is not null) desc, a.updated_at desc
    limit 1;
  if v_app.id is not null then
    return jsonb_build_object('application_id', v_app.id, 'listing_id', v_app.listing_id,
      'signed', v_app.status = 'accepted' and v_app.signed_at is not null);
  end if;

  select * into v_listing from public.marketplace_listings l
    where l.company_id = p_company_id and length(trim(coalesce(l.contract_body, ''))) >= 40
    order by (l.status = 'open') desc, l.created_at
    limit 1;
  if v_listing.id is null then
    -- The company has no campaign yet: one is written with the standard pay,
    -- the same numbers pay_assignment falls back to, so there is an agreement.
    select * into v_company from public.companies where id = p_company_id;
    insert into public.marketplace_listings (company_id, title, brand_color)
    values (p_company_id, v_company.name || ' creators', public.listing_color(v_company.name))
    returning * into v_listing;
    update public.marketplace_listings
      set contract_body = public.listing_contract(v_listing, v_company.name)
      where id = v_listing.id returning * into v_listing;
  end if;

  v_body := public.creator_contract(v_listing, v_uid);
  insert into public.marketplace_applications as a (
    listing_id, company_id, creator_id, origin, status,
    contract_title, contract_body, contract_version, contract_sha256,
    decided_at, start_date
  )
  values (
    v_listing.id, p_company_id, v_uid, 'invited', 'offered',
    v_listing.contract_title, v_body, v_listing.contract_version,
    encode(sha256(convert_to(v_body, 'UTF8')), 'hex'),
    now(), current_date
  )
  -- An old application they withdrew or that was declined becomes the offer.
  on conflict (listing_id, creator_id) do update
    set status = 'offered',
        contract_title = excluded.contract_title, contract_body = excluded.contract_body,
        contract_version = excluded.contract_version, contract_sha256 = excluded.contract_sha256,
        signed_name = null, signed_at = null,
        decided_at = now(), start_date = current_date, updated_at = now()
  returning * into v_app;

  return jsonb_build_object('application_id', v_app.id, 'listing_id', v_app.listing_id, 'signed', false);
end;
$$;

-- No post is handed in for a company without a signed agreement. Someone who
-- manages the company and also posts for it signs nothing with themselves.
create or replace function public.require_agreement_to_submit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status is distinct from 'submitted')
     and exists (
       select 1 from public.company_members m
       where m.company_id = new.company_id and m.profile_id = new.creator_id
         and m.removed_at is null and m.role = 'creator')
     and not public.has_signed_agreement(new.company_id, new.creator_id) then
    raise exception 'Sign your agreement before you post';
  end if;
  return new;
end;
$$;

drop trigger if exists assignments_require_agreement on public.assignments;
create trigger assignments_require_agreement
  before insert or update of status on public.assignments
  for each row execute function public.require_agreement_to_submit();

-- 9. Ending ----------------------------------------------------------------------------

create or replace function public.end_agreement_on_removal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text;
begin
  if tg_op = 'DELETE' then
    update public.signed_agreements
      set ended_at = now(), ended_reason = 'creator_left'
      where company_id = old.company_id and creator_id = old.profile_id and ended_at is null;
    return old;
  end if;
  if old.removed_at is null and new.removed_at is not null then
    v_reason := case when auth.uid() = new.profile_id then 'creator_left' else 'company_removed' end;
    update public.signed_agreements
      set ended_at = now(), ended_reason = v_reason
      where company_id = new.company_id and creator_id = new.profile_id and ended_at is null;
    -- Coming back means a new agreement.
    update public.marketplace_applications
      set status = 'withdrawn', updated_at = now()
      where company_id = new.company_id and creator_id = new.profile_id
        and status in ('accepted', 'offered', 'invited');
  end if;
  return new;
end;
$$;

drop trigger if exists company_members_end_agreement on public.company_members;
create trigger company_members_end_agreement
  after update of removed_at or delete on public.company_members
  for each row execute function public.end_agreement_on_removal();

-- 10. Who accepted the Noni Terms ---------------------------------------------------------

create table if not exists public.terms_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  -- 'creator': the person, for their own account. 'company': a company
  -- admin, for the company.
  audience text not null check (audience in ('creator', 'company')),
  company_id uuid,
  version text not null check (version ~ '^\d{4}-\d{2}-\d{2}$'),
  accepted_at timestamptz not null default now(),
  ip text,
  user_agent text
);

create unique index if not exists terms_acceptances_once on public.terms_acceptances
  (user_id, audience, coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid), version);

alter table public.terms_acceptances enable row level security;

drop policy if exists terms_acceptances_read on public.terms_acceptances;
create policy terms_acceptances_read on public.terms_acceptances
  for select to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());

revoke all on public.terms_acceptances from anon, authenticated;
grant select on public.terms_acceptances to authenticated;

create or replace function public.accept_terms(p_audience text, p_version text, p_company_id uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_headers json;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_audience not in ('creator', 'company') or coalesce(p_version, '') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'unknown terms';
  end if;
  if p_audience = 'company' and not exists (
    select 1 from public.company_members m
    where m.company_id = p_company_id and m.profile_id = v_uid and m.removed_at is null
      and m.role in ('company_admin', 'campaign_manager')
  ) then
    raise exception 'company admins only' using errcode = '42501';
  end if;
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    v_headers := null;
  end;
  insert into public.terms_acceptances (user_id, audience, company_id, version, ip, user_agent)
  values (
    v_uid, p_audience, case when p_audience = 'company' then p_company_id end, p_version,
    left(nullif(trim(split_part(coalesce(nullif(v_headers ->> 'x-signer-ip', ''), v_headers ->> 'x-forwarded-for', ''), ',', 1)), ''), 64),
    left(nullif(trim(coalesce(nullif(v_headers ->> 'x-signer-agent', ''), v_headers ->> 'user-agent', '')), ''), 400)
  )
  on conflict do nothing;
end;
$$;

revoke all on function public.accept_terms(text, text, uuid) from public, anon;
grant execute on function public.accept_terms(text, text, uuid) to authenticated;
