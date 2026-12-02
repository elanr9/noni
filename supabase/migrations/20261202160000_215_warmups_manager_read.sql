-- 215: a company's managers see which of its creators are inside their 48 hour
-- warm up (migration 214), so their Creators list can say "Warming up, 31h left".

drop policy if exists creator_warmups_manager on public.creator_warmups;
create policy creator_warmups_manager on public.creator_warmups
  for select to authenticated
  using (public.is_manager_of(company_id));
