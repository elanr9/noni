-- 186: a profile photo for a creator no company has taken on yet.
--
-- Migration 007 lets a person write only avatars/{active company}/{user}.jpg.
-- A creator who signed up through the marketplace has no active company, so
-- current_company_id() is null and no path is writable: they cannot add a
-- photo before applying. This adds one personal path, avatars/{user}/{user}.jpg,
-- writable by its owner and readable by the owner and by campaign managers
-- (the people who read applicant profiles). Company paths keep working as before.

drop policy if exists "users insert personal avatar" on storage.objects;
create policy "users insert personal avatar" on storage.objects
  for insert
  with check (
    bucket_id = 'avatars'
    and name = auth.uid()::text || '/' || auth.uid()::text || '.jpg'
  );

drop policy if exists "users update personal avatar" on storage.objects;
create policy "users update personal avatar" on storage.objects
  for update
  using (
    bucket_id = 'avatars'
    and name = auth.uid()::text || '/' || auth.uid()::text || '.jpg'
  )
  with check (
    bucket_id = 'avatars'
    and name = auth.uid()::text || '/' || auth.uid()::text || '.jpg'
  );

drop policy if exists "read personal avatars" on storage.objects;
create policy "read personal avatars" on storage.objects
  for select
  using (
    bucket_id = 'avatars'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or (
        public.is_campaign_manager()
        and name = (storage.foldername(name))[1] || '/' || (storage.foldername(name))[1] || '.jpg'
      )
    )
  );
