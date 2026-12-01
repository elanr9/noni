-- 205: an application landing or changing bumps company_activity, so the
-- manager's Review badge moves the moment a creator applies (the tab bar
-- listens on company_activity).

drop trigger if exists marketplace_applications_bump_activity on public.marketplace_applications;
create trigger marketplace_applications_bump_activity
  after insert or update of status on public.marketplace_applications
  for each row execute function public.bump_company_activity();
