-- Files Noni no longer needs, listed for the storage sweep (publish-due runs it
-- every five minutes and removes them through the storage API, never by
-- deleting storage.objects rows, which would strand the file itself).
--
--   1. The feed recordings and profile screenshots of an approved account:
--      they exist to be reviewed once, and the review is over.
--   2. Anything in account-verification no account points at, a day old: a
--      send that failed half way, or a recording that was replaced. The
--      company's own template pictures (<company>/template/...) are kept.
--   3. Uploaded brief documents, a day old: the posts were written from them.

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
  limit greatest(1, least(p_limit, 1000));
$$;

revoke all on function public.storage_sweep_list(int) from public, anon, authenticated;
grant execute on function public.storage_sweep_list(int) to service_role;
