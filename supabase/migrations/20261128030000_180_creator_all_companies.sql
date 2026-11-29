-- 180: A creator sees and works on every company they belong to at once.
--
-- Until now every read and write was limited to profiles.active_company_id, so
-- someone creating for five companies had to switch five times. A person
-- could already switch to any company they belong to, so letting the same
-- policies match every membership grants nothing new.
--
--   * my_company_ids(): every company the caller is an active member of (plus
--     the active company, which keeps platform admins working as before).
--   * can_create_in(company): can_create() for one company instead of the
--     active one.
--   * Every policy that is not a manager or permission policy and was pinned
--     to current_company_id() now matches any of the caller's companies.
--     Manager policies are left for the manager side pass.

create or replace function public.my_company_ids()
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(distinct x), '{}'::uuid[])
  from (
    select m.company_id as x
    from public.company_members m
    where m.profile_id = auth.uid() and m.removed_at is null
    union all
    select public.current_company_id()
  ) s
  where x is not null
$$;

create or replace function public.can_create_in(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.company_members m
    where m.profile_id = auth.uid()
      and m.company_id = p_company_id
      and m.removed_at is null
      and (m.role = 'creator' or m.can_create)
  )
$$;

grant execute on function public.my_company_ids() to authenticated;
grant execute on function public.can_create_in(uuid) to authenticated;

drop policy if exists "same company read ai feedback" on public.ai_feedback;
create policy "same company read ai feedback" on public.ai_feedback
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company write ai feedback" on public.ai_feedback;
create policy "same company write ai feedback" on public.ai_feedback
  as permissive for insert to public
  with check ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "read own and global learnings" on public.ai_learnings;
create policy "read own and global learnings" on public.ai_learnings
  as permissive for select to public
  using (((company_id IS NULL) OR (company_id = ANY ((SELECT public.my_company_ids())))));

drop policy if exists "creators update own assignments" on public.assignments;
create policy "creators update own assignments" on public.assignments
  as permissive for update to public
  using (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid()) AND public.can_create_in(company_id)))
  with check (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid())));

drop policy if exists "same company read assignments" on public.assignments;
create policy "same company read assignments" on public.assignments
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read attribution" on public.attribution_links;
create policy "same company read attribution" on public.attribution_links
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read ban list" on public.ban_list;
create policy "same company read ban list" on public.ban_list
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read banned claims" on public.banned_claims;
create policy "same company read banned claims" on public.banned_claims
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "brain_features_company_select" on public.brain_features;
create policy "brain_features_company_select" on public.brain_features
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read brand docs" on public.brand_docs;
create policy "same company read brand docs" on public.brand_docs
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read brand" on public.brand_profiles;
create policy "same company read brand" on public.brand_profiles
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read ai snapshots" on public.brief_ai_snapshots;
create policy "same company read ai snapshots" on public.brief_ai_snapshots
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read edit diffs" on public.brief_edit_diffs;
create policy "same company read edit diffs" on public.brief_edit_diffs
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read brief review events" on public.brief_review_events;
create policy "same company read brief review events" on public.brief_review_events
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read brief segments" on public.brief_segments;
create policy "same company read brief segments" on public.brief_segments
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "brief_templates_company_select" on public.brief_templates;
create policy "brief_templates_company_select" on public.brief_templates
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read brief validations" on public.brief_validations;
create policy "same company read brief validations" on public.brief_validations
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read briefs" on public.briefs;
create policy "same company read briefs" on public.briefs
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read calendar events" on public.calendar_events;
create policy "same company read calendar events" on public.calendar_events
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read campaign briefs" on public.campaign_briefs;
create policy "same company read campaign briefs" on public.campaign_briefs
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read campaigns" on public.campaigns;
create policy "same company read campaigns" on public.campaigns
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "own chat mutes" on public.chat_mutes;
create policy "own chat mutes" on public.chat_mutes
  as permissive for all to public
  using ((profile_id = auth.uid()))
  with check (((profile_id = auth.uid()) AND (company_id = ANY ((SELECT public.my_company_ids())))));

drop policy if exists "same company read claims" on public.claims;
create policy "same company read claims" on public.claims
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read" on public.companies;
create policy "same company read" on public.companies
  as permissive for select to public
  using ((id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "members read company research" on public.company_research;
create policy "members read company research" on public.company_research
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "creators read released own tasks" on public.content_tasks;
create policy "creators read released own tasks" on public.content_tasks
  as permissive for select to public
  using (((company_id = ANY ((SELECT public.my_company_ids()))) AND (assigned_to = auth.uid()) AND (status IS NOT NULL)));

drop policy if exists "creators update assigned tasks" on public.content_tasks;
create policy "creators update assigned tasks" on public.content_tasks
  as permissive for update to public
  using (((company_id = ANY ((SELECT public.my_company_ids()))) AND (assigned_to = auth.uid()) AND public.can_create_in(company_id)))
  with check (((company_id = ANY ((SELECT public.my_company_ids()))) AND (assigned_to = auth.uid())));

drop policy if exists "same company read templates" on public.content_templates;
create policy "same company read templates" on public.content_templates
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "creators insert own account" on public.creator_accounts;
create policy "creators insert own account" on public.creator_accounts
  as permissive for insert to public
  with check (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid())));

drop policy if exists "creators read own account" on public.creator_accounts;
create policy "creators read own account" on public.creator_accounts
  as permissive for select to public
  using (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid())));

drop policy if exists "creators resubmit own account" on public.creator_accounts;
create policy "creators resubmit own account" on public.creator_accounts
  as permissive for update to public
  using (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid()) AND (status <> 'approved'::text)))
  with check (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid())));

drop policy if exists "creators own their projects" on public.creator_projects;
create policy "creators own their projects" on public.creator_projects
  as permissive for all to public
  using (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid())))
  with check (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid())));

drop policy if exists "creators read own streak" on public.creator_streaks;
create policy "creators read own streak" on public.creator_streaks
  as permissive for select to public
  using (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid())));

drop policy if exists "creators insert own wallet" on public.creator_wallets;
create policy "creators insert own wallet" on public.creator_wallets
  as permissive for insert to public
  with check (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid()) AND (available_cents = 0) AND (pending_cents = 0) AND (payout_ready = false) AND (payout_rail = 'stripe'::text) AND (stripe_connect_account_id IS NULL) AND (mercury_recipient_id IS NULL) AND (mercury_invite_id IS NULL) AND (mercury_onboarding_url IS NULL) AND (mercury_invite_status = 'none'::text) AND (mercury_w9_status = 'none'::text) AND (mercury_invite_sent_at IS NULL) AND (mercury_invite_reminder_sent_at IS NULL) AND (mercury_onboarded_at IS NULL)));

drop policy if exists "creators read own wallet" on public.creator_wallets;
create policy "creators read own wallet" on public.creator_wallets
  as permissive for select to public
  using (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid())));

drop policy if exists "feature_screenshots_company_select" on public.feature_screenshots;
create policy "feature_screenshots_company_select" on public.feature_screenshots
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read format examples" on public.format_examples;
create policy "same company read format examples" on public.format_examples
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read format stats" on public.format_stats;
create policy "same company read format stats" on public.format_stats
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read hooks" on public.hook_bank;
create policy "same company read hooks" on public.hook_bank
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read library briefs" on public.library_briefs;
create policy "same company read library briefs" on public.library_briefs
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "creators submit library ideas" on public.library_items;
create policy "creators submit library ideas" on public.library_items
  as permissive for insert to public
  with check (((company_id = ANY ((SELECT public.my_company_ids()))) AND (source = 'from_creator'::text) AND (created_by = auth.uid())));

drop policy if exists "same company read library" on public.library_items;
create policy "same company read library" on public.library_items
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "insert into accessible chats" on public.manager_messages;
create policy "insert into accessible chats" on public.manager_messages
  as permissive for insert to public
  with check (((company_id = ANY ((SELECT public.my_company_ids()))) AND (author_id = auth.uid()) AND can_access_manager_chat(chat_id)));

drop policy if exists "read accessible chat messages" on public.manager_messages;
create policy "read accessible chat messages" on public.manager_messages
  as permissive for select to public
  using (((company_id = ANY ((SELECT public.my_company_ids()))) AND can_access_manager_chat(chat_id)));

drop policy if exists "media library same company read" on public.media_library;
create policy "media library same company read" on public.media_library
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "creators read own mercury payouts" on public.mercury_payouts;
create policy "creators read own mercury payouts" on public.mercury_payouts
  as permissive for select to public
  using (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid())));

drop policy if exists "own message reads" on public.message_reads;
create policy "own message reads" on public.message_reads
  as permissive for all to public
  using ((profile_id = auth.uid()))
  with check (((profile_id = auth.uid()) AND (company_id = ANY ((SELECT public.my_company_ids())))));

drop policy if exists "creators post to own thread" on public.messages;
create policy "creators post to own thread" on public.messages
  as permissive for insert to public
  with check (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid()) AND (author_id = auth.uid())));

drop policy if exists "creators read own thread" on public.messages;
create policy "creators read own thread" on public.messages
  as permissive for select to public
  using (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid())));

drop policy if exists "creators read own payouts" on public.payouts;
create policy "creators read own payouts" on public.payouts
  as permissive for select to public
  using (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid())));

drop policy if exists "same company read metrics" on public.post_metrics;
create policy "same company read metrics" on public.post_metrics
  as permissive for select to public
  using ((EXISTS ( SELECT 1
   FROM ((posts p
     LEFT JOIN content_tasks t ON ((t.id = p.task_id)))
     LEFT JOIN assignments a ON ((a.id = p.assignment_id)))
  WHERE ((p.id = post_metrics.post_id) AND (COALESCE(t.company_id, a.company_id) = ANY ((SELECT public.my_company_ids())))))));

drop policy if exists "same company read post types" on public.post_types;
create policy "same company read post types" on public.post_types
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read posts" on public.posts;
create policy "same company read posts" on public.posts
  as permissive for select to public
  using (((EXISTS ( SELECT 1
   FROM content_tasks t
  WHERE ((t.id = posts.task_id) AND (t.company_id = ANY ((SELECT public.my_company_ids())))))) OR (EXISTS ( SELECT 1
   FROM assignments a
  WHERE ((a.id = posts.assignment_id) AND (a.company_id = ANY ((SELECT public.my_company_ids()))))))));

drop policy if exists "same company read approved features" on public.product_features;
create policy "same company read approved features" on public.product_features
  as permissive for select to public
  using (((company_id = ANY ((SELECT public.my_company_ids()))) AND approved));

drop policy if exists "creators manage own recording drafts" on public.recording_drafts;
create policy "creators manage own recording drafts" on public.recording_drafts
  as permissive for all to public
  using ((creator_id = auth.uid()))
  with check (((creator_id = auth.uid()) AND (company_id = ANY ((SELECT public.my_company_ids())))));

drop policy if exists "members read reference studies" on public.reference_studies;
create policy "members read reference studies" on public.reference_studies
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read revenue" on public.revenue_events;
create policy "same company read revenue" on public.revenue_events
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "creators comment own assignment submissions" on public.review_events;
create policy "creators comment own assignment submissions" on public.review_events
  as permissive for insert to public
  with check (((author_id = auth.uid()) AND (action = 'comment'::text) AND (EXISTS ( SELECT 1
   FROM (submissions s
     JOIN assignments a ON ((a.id = s.assignment_id)))
  WHERE ((s.id = review_events.submission_id) AND (s.creator_id = auth.uid()) AND (a.creator_id = auth.uid()) AND (a.company_id = ANY ((SELECT public.my_company_ids()))))))));

drop policy if exists "creators comment own submissions" on public.review_events;
create policy "creators comment own submissions" on public.review_events
  as permissive for insert to public
  with check (((author_id = auth.uid()) AND (action = 'comment'::text) AND (EXISTS ( SELECT 1
   FROM (submissions s
     JOIN content_tasks t ON ((t.id = s.task_id)))
  WHERE ((s.id = review_events.submission_id) AND (s.creator_id = auth.uid()) AND (t.company_id = ANY ((SELECT public.my_company_ids()))) AND (t.assigned_to = auth.uid()))))));

drop policy if exists "same company read assignment reviews" on public.review_events;
create policy "same company read assignment reviews" on public.review_events
  as permissive for select to public
  using ((EXISTS ( SELECT 1
   FROM (submissions s
     JOIN assignments a ON ((a.id = s.assignment_id)))
  WHERE ((s.id = review_events.submission_id) AND (a.company_id = ANY ((SELECT public.my_company_ids())))))));

drop policy if exists "same company read reviews" on public.review_events;
create policy "same company read reviews" on public.review_events
  as permissive for select to public
  using ((EXISTS ( SELECT 1
   FROM (submissions s
     JOIN content_tasks t ON ((t.id = s.task_id)))
  WHERE ((s.id = review_events.submission_id) AND (t.company_id = ANY ((SELECT public.my_company_ids())))))));

drop policy if exists "same company read search queries" on public.search_queries;
create policy "same company read search queries" on public.search_queries
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read source accounts" on public.source_accounts;
create policy "same company read source accounts" on public.source_accounts
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "creators insert own submission segments" on public.submission_segments;
create policy "creators insert own submission segments" on public.submission_segments
  as permissive for insert to public
  with check (((company_id = ANY ((SELECT public.my_company_ids()))) AND (EXISTS ( SELECT 1
   FROM submissions s
  WHERE ((s.id = submission_segments.submission_id) AND (s.creator_id = auth.uid()))))));

drop policy if exists "same company read submission segments" on public.submission_segments;
create policy "same company read submission segments" on public.submission_segments
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "creators insert assignment submissions" on public.submissions;
create policy "creators insert assignment submissions" on public.submissions
  as permissive for insert to public
  with check (((creator_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM assignments a
  WHERE ((a.id = submissions.assignment_id) AND (a.creator_id = auth.uid()) AND (a.company_id = ANY ((SELECT public.my_company_ids()))))))));

drop policy if exists "creators insert own submissions" on public.submissions;
create policy "creators insert own submissions" on public.submissions
  as permissive for insert to public
  with check (((creator_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM content_tasks t
  WHERE ((t.id = submissions.task_id) AND (t.company_id = ANY ((SELECT public.my_company_ids()))) AND (t.assigned_to = auth.uid()))))));

drop policy if exists "same company read assignment submissions" on public.submissions;
create policy "same company read assignment submissions" on public.submissions
  as permissive for select to public
  using ((EXISTS ( SELECT 1
   FROM assignments a
  WHERE ((a.id = submissions.assignment_id) AND (a.company_id = ANY ((SELECT public.my_company_ids())))))));

drop policy if exists "same company read submissions" on public.submissions;
create policy "same company read submissions" on public.submissions
  as permissive for select to public
  using ((EXISTS ( SELECT 1
   FROM content_tasks t
  WHERE ((t.id = submissions.task_id) AND (t.company_id = ANY ((SELECT public.my_company_ids())))))));

drop policy if exists "creators comment on own tasks" on public.task_comments;
create policy "creators comment on own tasks" on public.task_comments
  as permissive for insert to public
  with check (((company_id = ANY ((SELECT public.my_company_ids()))) AND (author_id = auth.uid()) AND (author_role = 'creator'::text) AND (EXISTS ( SELECT 1
   FROM content_tasks t
  WHERE ((t.id = task_comments.task_id) AND (t.assigned_to = auth.uid()))))));

drop policy if exists "creators read own task comments" on public.task_comments;
create policy "creators read own task comments" on public.task_comments
  as permissive for select to public
  using (((company_id = ANY ((SELECT public.my_company_ids()))) AND (EXISTS ( SELECT 1
   FROM content_tasks t
  WHERE ((t.id = task_comments.task_id) AND (t.assigned_to = auth.uid()))))));

drop policy if exists "same company read trends" on public.trend_items;
create policy "same company read trends" on public.trend_items
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "same company read vocabulary" on public.vocabulary;
create policy "same company read vocabulary" on public.vocabulary
  as permissive for select to public
  using ((company_id = ANY ((SELECT public.my_company_ids()))));

drop policy if exists "creators read own ledger" on public.wallet_ledger;
create policy "creators read own ledger" on public.wallet_ledger
  as permissive for select to public
  using (((company_id = ANY ((SELECT public.my_company_ids()))) AND (creator_id = auth.uid())));

