-- Scout no longer keeps pictures. It had copied every profile picture and six
-- video covers per person into storage (997 MB by 2026-12-05, nearly all of
-- Noni's storage). The website now asks the platform for a cover or a TikTok
-- profile picture when it shows one, the way a link preview does.
--
-- Added to the storage sweep (migration 220):
--   4. Scout video covers, a day old. One per new person is still copied so
--      vetting can look at it in the minutes after a search; nothing reads it
--      after that.
--   5. Scout TikTok profile pictures, a day old (none are made any more).
-- Instagram profile pictures stay: Instagram gives no address to ask for one.

create or replace function public.storage_sweep_list(p_limit int default 200)
returns table (bucket text, name text)
language sql
stable
security definer
set search_path = public, storage
as $$
  select 'account-verification'::text, p
  from public.creator_accounts a,
       unnest(array[a.instagram_recording_path, a.tiktok_recording_path, a.instagram_screenshot_path, a.tiktok_screenshot_path]) as p
  where a.status = 'approved' and p is not null
  union
  select o.bucket_id::text, o.name
  from storage.objects o
  where o.bucket_id = 'account-verification'
    and o.created_at < now() - interval '1 day'
    and (storage.foldername(o.name))[2] is distinct from 'template'
    and not exists (
      select 1 from public.creator_accounts a
      where o.name in (a.instagram_recording_path, a.tiktok_recording_path, a.instagram_screenshot_path, a.tiktok_screenshot_path)
    )
  union
  select o.bucket_id::text, o.name
  from storage.objects o
  where o.bucket_id = 'brief-imports'
    and o.created_at < now() - interval '1 day'
  union
  select o.bucket_id::text, o.name
  from storage.objects o
  where o.bucket_id = 'scout'
    and o.created_at < now() - interval '1 day'
    and (o.name ~ '/v[0-9]+$' or o.name ~ '^[^/]+/tiktok/[^/]+/avatar$')
  limit greatest(1, least(p_limit, 1000));
$$;

revoke all on function public.storage_sweep_list(int) from public, anon, authenticated;
grant execute on function public.storage_sweep_list(int) to service_role;
