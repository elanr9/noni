-- Removes everything seed.sql put into Inkbound AI and puts Inkbound's real
-- conversion_daily rows back for the days the mock touched.

begin;

alter table public.signed_agreements disable trigger signed_agreements_lock;

create temp table mock_users on commit drop as
  select id from auth.users where email like '%@mock.usenoni.app';

create temp table mock_days on commit drop as
  select distinct day from conversion_daily
  where company_id = 'b68fe1ac-1bb0-43b1-a817-d5a9bbbf9df8'
    and creator_id in (select id from mock_users);

delete from notifications
  where (company_id = 'b68fe1ac-1bb0-43b1-a817-d5a9bbbf9df8' and data->>'mock' = 'true')
     or profile_id in (select id from mock_users);
-- The stay active nudges (migration after the seed was written) point at mock creators too.
delete from creator_reminders where creator_id in (select id from mock_users);
delete from wallet_ledger where creator_id in (select id from mock_users);
delete from post_metrics where post_id in (
  select p.id from posts p join assignments a on a.id = p.assignment_id
  where a.creator_id in (select id from mock_users));
delete from posts where assignment_id in (
  select id from assignments where creator_id in (select id from mock_users));
update assignments set submission_id = null where creator_id in (select id from mock_users);
delete from submissions where creator_id in (select id from mock_users);
delete from assignments where creator_id in (select id from mock_users);
delete from signed_agreements where creator_id in (select id from mock_users);
delete from marketplace_applications where creator_id in (select id from mock_users);
delete from creator_accounts where creator_id in (select id from mock_users);
delete from creator_wallets where creator_id in (select id from mock_users);

delete from conversion_daily
  where company_id = 'b68fe1ac-1bb0-43b1-a817-d5a9bbbf9df8'
    and (creator_id in (select id from mock_users)
         or (creator_id is null and day in (select day from mock_days)));
insert into conversion_daily
  select b.* from mock_seed.conversion_backup b
  where b.creator_id is null and b.day in (select day from mock_days)
  on conflict (company_id, day, creator_id) do nothing;

-- Sign-ups: the real signup_daily and Inkbound's own Supabase project back,
-- then new_accounts rebuilt from them (the hourly sync then carries on).
delete from signup_daily where company_id = 'b68fe1ac-1bb0-43b1-a817-d5a9bbbf9df8';
insert into signup_daily select * from mock_seed.signup_backup;
update company_signup_sources set sync_paused = false
  where company_id = 'b68fe1ac-1bb0-43b1-a817-d5a9bbbf9df8';
select refresh_signups('b68fe1ac-1bb0-43b1-a817-d5a9bbbf9df8', '2000-01-01');

delete from briefs
  where company_id = 'b68fe1ac-1bb0-43b1-a817-d5a9bbbf9df8'
    and created_by in (select id from mock_users);
delete from campaigns where id in (select id from mock_seed.marker where kind = 'campaign');
delete from company_invites where email like '%@mock.usenoni.app';
delete from company_members where profile_id in (select id from mock_users);
delete from profiles where id in (select id from mock_users);
delete from auth.users where id in (select id from mock_users);

alter table public.signed_agreements enable trigger signed_agreements_lock;

drop schema mock_seed cascade;

commit;
