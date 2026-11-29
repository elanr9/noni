-- 188: both sides are emailed their copy the moment an agreement is signed.
-- archive_signed_agreement (187) now hands the new permanent copy to the
-- agreement-signed edge function, which emails the creator and the company's
-- admins a link to it. A failed email never fails the signature.

create or replace function public.archive_signed_agreement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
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
