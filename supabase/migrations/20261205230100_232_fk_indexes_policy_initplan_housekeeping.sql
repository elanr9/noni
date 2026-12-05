-- Database housekeeping from the 2026-12-05 audit. Nothing here changes what
-- any query returns or who may read or write a row.
--
-- 1. An index under every foreign key on a live table that had none, so
--    deleting a profile, company, brief or post no longer scans each child
--    table, and joins on these columns can use an index.
-- 2. One exact duplicate index goes.
-- 3. Policies that call auth.uid() once per row call it once per query
--    instead: auth.uid() becomes (select auth.uid()). Same rows, same rules.
-- 4. Trigger functions stop being listed as callable through the API. A
--    trigger function cannot be called directly, and firing a trigger never
--    checks EXECUTE, so nothing that works today depends on the grant.
-- 5. Cron run history is kept for 7 days. It was never pruned and had grown
--    to half the database.

-- 1. Foreign key indexes

create index if not exists ai_feedback_brief_id_fk_idx on public.ai_feedback (brief_id);
create index if not exists ai_feedback_created_by_fk_idx on public.ai_feedback (created_by);
create index if not exists applications_company_id_fk_idx on public.applications (company_id);
create index if not exists applications_decided_by_fk_idx on public.applications (decided_by);
create index if not exists assignment_segment_edits_company_id_fk_idx on public.assignment_segment_edits (company_id);
create index if not exists assignment_segment_edits_segment_id_fk_idx on public.assignment_segment_edits (segment_id);
create index if not exists assignments_music_approved_by_fk_idx on public.assignments (music_approved_by);
create index if not exists assignments_brief_id_fk_idx on public.assignments (brief_id);
create index if not exists assignments_submission_id_fk_idx on public.assignments (submission_id);
create index if not exists assignments_library_brief_id_fk_idx on public.assignments (library_brief_id);
create index if not exists brain_conflicts_resolved_by_fk_idx on public.brain_conflicts (resolved_by);
create index if not exists brain_facts_confirmed_by_fk_idx on public.brain_facts (confirmed_by);
create index if not exists brain_facts_supersedes_fk_idx on public.brain_facts (supersedes);
create index if not exists brain_questions_answered_by_fk_idx on public.brain_questions (answered_by);
create index if not exists brain_sources_created_by_fk_idx on public.brain_sources (created_by);
create index if not exists brand_profiles_company_id_fk_idx on public.brand_profiles (company_id);
create index if not exists brief_ai_snapshots_created_by_fk_idx on public.brief_ai_snapshots (created_by);
create index if not exists brief_edit_diffs_snapshot_id_fk_idx on public.brief_edit_diffs (snapshot_id);
create index if not exists brief_edit_diffs_campaign_id_fk_idx on public.brief_edit_diffs (campaign_id);
create index if not exists brief_imports_created_by_fk_idx on public.brief_imports (created_by);
create index if not exists brief_segments_company_id_fk_idx on public.brief_segments (company_id);
create index if not exists brief_templates_feature_id_fk_idx on public.brief_templates (feature_id);
create index if not exists brief_validations_brief_id_fk_idx on public.brief_validations (brief_id);
create index if not exists briefs_created_by_fk_idx on public.briefs (created_by);
create index if not exists briefs_cta_feature_id_fk_idx on public.briefs (cta_feature_id);
create index if not exists campaign_briefs_company_id_fk_idx on public.campaign_briefs (company_id);
create index if not exists campaigns_company_id_fk_idx on public.campaigns (company_id);
create index if not exists chat_mutes_chat_id_fk_idx on public.chat_mutes (chat_id);
create index if not exists chat_mutes_creator_id_fk_idx on public.chat_mutes (creator_id);
create index if not exists chat_mutes_company_id_fk_idx on public.chat_mutes (company_id);
create index if not exists company_credit_ledger_creator_id_fk_idx on public.company_credit_ledger (creator_id);
create index if not exists company_invites_company_id_fk_idx on public.company_invites (company_id);
create index if not exists company_invites_invited_by_fk_idx on public.company_invites (invited_by);
create index if not exists content_reports_resolved_by_fk_idx on public.content_reports (resolved_by);
create index if not exists content_reports_company_id_fk_idx on public.content_reports (company_id);
create index if not exists content_reports_target_user_id_fk_idx on public.content_reports (target_user_id);
create index if not exists conversion_daily_creator_id_fk_idx on public.conversion_daily (creator_id);
create index if not exists creator_accounts_decided_by_fk_idx on public.creator_accounts (decided_by);
create index if not exists creator_accounts_creator_id_fk_idx on public.creator_accounts (creator_id);
create index if not exists creator_projects_creator_id_fk_idx on public.creator_projects (creator_id);
create index if not exists creator_reminders_creator_id_fk_idx on public.creator_reminders (creator_id);
create index if not exists creator_setup_progress_company_id_fk_idx on public.creator_setup_progress (company_id);
create index if not exists creator_social_profiles_company_id_fk_idx on public.creator_social_profiles (company_id);
create index if not exists creator_streaks_creator_id_fk_idx on public.creator_streaks (creator_id);
create index if not exists creator_wallets_creator_id_fk_idx on public.creator_wallets (creator_id);
create index if not exists creator_warmups_creator_id_fk_idx on public.creator_warmups (creator_id);
create index if not exists library_briefs_created_by_fk_idx on public.library_briefs (created_by);
create index if not exists library_items_post_type_id_fk_idx on public.library_items (post_type_id);
create index if not exists library_items_video_brief_id_fk_idx on public.library_items (video_brief_id);
create index if not exists library_items_created_by_fk_idx on public.library_items (created_by);
create index if not exists library_items_post_id_fk_idx on public.library_items (post_id);
create index if not exists library_items_creator_id_fk_idx on public.library_items (creator_id);
create index if not exists library_items_carousel_brief_id_fk_idx on public.library_items (carousel_brief_id);
create index if not exists library_items_last_brief_id_fk_idx on public.library_items (last_brief_id);
create index if not exists manager_chat_members_profile_id_fk_idx on public.manager_chat_members (profile_id);
create index if not exists manager_chat_reads_profile_id_fk_idx on public.manager_chat_reads (profile_id);
create index if not exists manager_chats_created_by_fk_idx on public.manager_chats (created_by);
create index if not exists manager_chats_campaign_id_fk_idx on public.manager_chats (campaign_id);
create index if not exists manager_chats_user_a_fk_idx on public.manager_chats (user_a);
create index if not exists manager_chats_user_b_fk_idx on public.manager_chats (user_b);
create index if not exists manager_message_reactions_profile_id_fk_idx on public.manager_message_reactions (profile_id);
create index if not exists manager_messages_company_id_fk_idx on public.manager_messages (company_id);
create index if not exists manager_messages_author_id_fk_idx on public.manager_messages (author_id);
create index if not exists manager_messages_reply_to_id_fk_idx on public.manager_messages (reply_to_id);
create index if not exists manager_messages_assignment_id_fk_idx on public.manager_messages (assignment_id);
create index if not exists manager_messages_brief_id_fk_idx on public.manager_messages (brief_id);
create index if not exists marketplace_applications_invited_by_fk_idx on public.marketplace_applications (invited_by);
create index if not exists marketplace_applications_decided_by_fk_idx on public.marketplace_applications (decided_by);
create index if not exists marketplace_listings_created_by_fk_idx on public.marketplace_listings (created_by);
create index if not exists marketplace_matches_creator_id_fk_idx on public.marketplace_matches (creator_id);
create index if not exists marketplace_messages_company_id_fk_idx on public.marketplace_messages (company_id);
create index if not exists marketplace_messages_sender_id_fk_idx on public.marketplace_messages (sender_id);
create index if not exists media_library_created_by_fk_idx on public.media_library (created_by);
create index if not exists mercury_payouts_company_id_fk_idx on public.mercury_payouts (company_id);
create index if not exists message_reads_creator_id_fk_idx on public.message_reads (creator_id);
create index if not exists message_reads_profile_id_fk_idx on public.message_reads (profile_id);
create index if not exists messages_brief_id_fk_idx on public.messages (brief_id);
create index if not exists messages_author_id_fk_idx on public.messages (author_id);
create index if not exists messages_creator_id_fk_idx on public.messages (creator_id);
create index if not exists messages_assignment_id_fk_idx on public.messages (assignment_id);
create index if not exists notifications_company_id_fk_idx on public.notifications (company_id);
create index if not exists payouts_company_id_fk_idx on public.payouts (company_id);
create index if not exists post_variants_company_id_fk_idx on public.post_variants (company_id);
create index if not exists post_variants_creator_id_fk_idx on public.post_variants (creator_id);
create index if not exists posts_submission_id_fk_idx on public.posts (submission_id);
create index if not exists recording_drafts_creator_id_fk_idx on public.recording_drafts (creator_id);
create index if not exists recording_drafts_company_id_fk_idx on public.recording_drafts (company_id);
create index if not exists reference_posts_company_id_fk_idx on public.reference_posts (company_id);
create index if not exists reference_studies_library_item_id_fk_idx on public.reference_studies (library_item_id);
create index if not exists review_events_author_id_fk_idx on public.review_events (author_id);
create index if not exists review_events_segment_id_fk_idx on public.review_events (segment_id);
create index if not exists review_events_submission_id_fk_idx on public.review_events (submission_id);
create index if not exists scout_creators_run_id_fk_idx on public.scout_creators (run_id);
create index if not exists scout_creators_profile_id_fk_idx on public.scout_creators (profile_id);
create index if not exists scout_requests_requested_by_fk_idx on public.scout_requests (requested_by);
create index if not exists scout_runs_created_by_fk_idx on public.scout_runs (created_by);
create index if not exists submission_segments_company_id_fk_idx on public.submission_segments (company_id);
create index if not exists submission_segments_brief_segment_id_fk_idx on public.submission_segments (brief_segment_id);
create index if not exists submissions_project_id_fk_idx on public.submissions (project_id);
create index if not exists submissions_creator_id_fk_idx on public.submissions (creator_id);
create index if not exists user_blocks_blocked_company_id_fk_idx on public.user_blocks (blocked_company_id);
create index if not exists user_blocks_blocked_user_id_fk_idx on public.user_blocks (blocked_user_id);
create index if not exists wallet_ledger_company_id_fk_idx on public.wallet_ledger (company_id);
create index if not exists wallet_ledger_payout_id_fk_idx on public.wallet_ledger (payout_id);

-- 2. Same columns and order as the unique key brief_segments_brief_id_slot_index_key
drop index if exists public.brief_segments_brief;

-- 3. auth.uid() once per query
alter policy "agreement_updates_read" on public.agreement_updates
  using (((creator_id = (select auth.uid())) OR is_platform_admin() OR ((company_id = current_company_id()) AND is_campaign_manager())));
alter policy "applications_read_own" on public.applications
  using (((user_id = (select auth.uid())) OR is_platform_admin()));
alter policy "members read assignment segment edits" on public.assignment_segment_edits
  using (((company_id = current_company_id()) AND (is_campaign_manager() OR (EXISTS ( SELECT 1
   FROM assignments a
  WHERE ((a.id = assignment_segment_edits.assignment_id) AND (a.creator_id = (select auth.uid()))))))));
alter policy "creators update own assignments" on public.assignments
  using (((company_id = current_company_id()) AND (creator_id = (select auth.uid())) AND can_create()))
  with check (((company_id = current_company_id()) AND (creator_id = (select auth.uid()))));
alter policy "own chat mutes" on public.chat_mutes
  using ((profile_id = (select auth.uid())))
  with check (((profile_id = (select auth.uid())) AND (company_id = current_company_id())));
alter policy "company_budget_invoices_admin_read" on public.company_budget_invoices
  using ((EXISTS ( SELECT 1
   FROM company_members m
  WHERE ((m.company_id = company_budget_invoices.company_id) AND (m.profile_id = (select auth.uid())) AND (m.role = 'company_admin'::text) AND (m.removed_at IS NULL)))));
alter policy "read own membership" on public.company_members
  using ((profile_id = (select auth.uid())));
alter policy "content_reports_select" on public.content_reports
  using (((reporter_id = (select auth.uid())) OR is_platform_admin()));
alter policy "creators read released own tasks" on public.content_tasks
  using (((company_id = current_company_id()) AND (assigned_to = (select auth.uid())) AND (status IS NOT NULL)));
alter policy "creators update assigned tasks" on public.content_tasks
  using (((company_id = current_company_id()) AND (assigned_to = (select auth.uid())) AND can_create()))
  with check (((company_id = current_company_id()) AND (assigned_to = (select auth.uid()))));
alter policy "creators insert own account" on public.creator_accounts
  with check (((company_id = current_company_id()) AND (creator_id = (select auth.uid()))));
alter policy "creators read own account" on public.creator_accounts
  using (((company_id = current_company_id()) AND (creator_id = (select auth.uid()))));
alter policy "creators resubmit own account" on public.creator_accounts
  using (((company_id = current_company_id()) AND (creator_id = (select auth.uid())) AND (status <> 'approved'::text)))
  with check (((company_id = current_company_id()) AND (creator_id = (select auth.uid()))));
alter policy "creator_bank_setup_read" on public.creator_bank_setup
  using (((creator_id = (select auth.uid())) OR is_platform_admin()));
alter policy "creator_legal_read" on public.creator_legal
  using (((user_id = (select auth.uid())) OR is_platform_admin()));
alter policy "creator_profiles_read" on public.creator_profiles
  using (((user_id = (select auth.uid())) OR is_platform_admin() OR (EXISTS ( SELECT 1
   FROM company_members m
  WHERE ((m.profile_id = creator_profiles.user_id) AND (m.removed_at IS NULL) AND is_member_of(m.company_id))))));
alter policy "creator_profiles_write_own" on public.creator_profiles
  using ((user_id = (select auth.uid())))
  with check ((user_id = (select auth.uid())));
alter policy "creators own their projects" on public.creator_projects
  using (((company_id = current_company_id()) AND (creator_id = (select auth.uid()))))
  with check (((company_id = current_company_id()) AND (creator_id = (select auth.uid()))));
alter policy "creators read own streak" on public.creator_streaks
  using (((company_id = current_company_id()) AND (creator_id = (select auth.uid()))));
alter policy "creators insert own wallet" on public.creator_wallets
  with check (((creator_id = (select auth.uid())) AND can_create_in(company_id) AND (available_cents = 0) AND (pending_cents = 0) AND (payout_ready = false) AND (payout_rail = 'stripe'::text) AND (stripe_connect_account_id IS NULL) AND (mercury_recipient_id IS NULL) AND (mercury_invite_id IS NULL) AND (mercury_onboarding_url IS NULL) AND (mercury_invite_status = 'none'::text) AND (mercury_w9_status = 'none'::text) AND (mercury_invite_sent_at IS NULL) AND (mercury_invite_reminder_sent_at IS NULL) AND (mercury_onboarded_at IS NULL)));
alter policy "creators read own wallet" on public.creator_wallets
  using ((creator_id = (select auth.uid())));
alter policy "creator_warmups_own" on public.creator_warmups
  using ((creator_id = (select auth.uid())));
alter policy "creators submit library ideas" on public.library_items
  with check (((company_id = current_company_id()) AND (source = 'from_creator'::text) AND (created_by = (select auth.uid()))));
alter policy "leave or remove channel members" on public.manager_chat_members
  using (((profile_id <> ( SELECT c.created_by
   FROM manager_chats c
  WHERE (c.id = manager_chat_members.chat_id))) AND ((profile_id = (select auth.uid())) OR (EXISTS ( SELECT 1
   FROM manager_chats c
  WHERE ((c.id = manager_chat_members.chat_id) AND (c.created_by = (select auth.uid()))))))));
alter policy "managers manage channel members" on public.manager_chat_members
  with check ((is_campaign_manager() AND (can_access_manager_chat(chat_id) OR (EXISTS ( SELECT 1
   FROM manager_chats c
  WHERE ((c.id = manager_chat_members.chat_id) AND (c.created_by = (select auth.uid()))))))));
alter policy "own chat reads" on public.manager_chat_reads
  using ((profile_id = (select auth.uid())))
  with check ((profile_id = (select auth.uid())));
alter policy "insert company chats" on public.manager_chats
  with check (((company_id = current_company_id()) AND ((is_campaign_manager() AND ((kind = 'brief'::text) OR (((select auth.uid()) = user_a) OR ((select auth.uid()) = user_b)) OR ((kind = 'channel'::text) AND (created_by = (select auth.uid()))))) OR ((kind = 'dm'::text) AND (((select auth.uid()) = user_a) OR ((select auth.uid()) = user_b)) AND (EXISTS ( SELECT 1
   FROM company_members m
  WHERE ((m.profile_id =
        CASE
            WHEN (manager_chats.user_a = (select auth.uid())) THEN manager_chats.user_b
            ELSE manager_chats.user_a
        END) AND (m.company_id = current_company_id()) AND (m.removed_at IS NULL) AND (m.role = ANY (ARRAY['campaign_manager'::text, 'company_admin'::text])))))) OR ((kind = 'brief'::text) AND (EXISTS ( SELECT 1
   FROM assignments a
  WHERE ((a.campaign_id = manager_chats.campaign_id) AND (a.company_id = current_company_id()) AND (a.creator_id = (select auth.uid())))))))));
alter policy "read accessible chats" on public.manager_chats
  using ((can_access_manager_chat(id) OR (is_member_of(company_id) AND (((kind = 'dm'::text) AND (((select auth.uid()) = user_a) OR ((select auth.uid()) = user_b))) OR ((kind = 'channel'::text) AND (created_by = (select auth.uid())))))));
alter policy "react in accessible chats" on public.manager_message_reactions
  using ((EXISTS ( SELECT 1
   FROM manager_messages m
  WHERE ((m.id = manager_message_reactions.message_id) AND can_access_manager_chat(m.chat_id)))))
  with check ((profile_id = (select auth.uid())));
alter policy "insert into accessible chats" on public.manager_messages
  with check (((company_id = current_company_id()) AND (author_id = (select auth.uid())) AND can_access_manager_chat(chat_id)));
alter policy "marketplace_applications_read" on public.marketplace_applications
  using (((creator_id = (select auth.uid())) OR is_platform_admin() OR ((company_id = current_company_id()) AND is_campaign_manager())));
alter policy "marketplace_messages_read" on public.marketplace_messages
  using ((is_platform_admin() OR ((company_id = current_company_id()) AND is_campaign_manager()) OR (EXISTS ( SELECT 1
   FROM marketplace_applications a
  WHERE ((a.id = marketplace_messages.application_id) AND (a.creator_id = (select auth.uid())))))));
alter policy "creators read own mercury payouts" on public.mercury_payouts
  using ((creator_id = (select auth.uid())));
alter policy "own message reads" on public.message_reads
  using ((profile_id = (select auth.uid())))
  with check (((profile_id = (select auth.uid())) AND (company_id = current_company_id())));
alter policy "creators post to own thread" on public.messages
  with check (((company_id = current_company_id()) AND (creator_id = (select auth.uid())) AND (author_id = (select auth.uid()))));
alter policy "creators read own thread" on public.messages
  using (((company_id = current_company_id()) AND (creator_id = (select auth.uid()))));
alter policy "mark own notifications" on public.notifications
  using ((profile_id = (select auth.uid())))
  with check ((profile_id = (select auth.uid())));
alter policy "own notifications" on public.notifications
  using ((profile_id = (select auth.uid())));
alter policy "creators read own payouts" on public.payouts
  using ((creator_id = (select auth.uid())));
alter policy "read own profile" on public.profiles
  using ((id = (select auth.uid())));
alter policy "users update own profile" on public.profiles
  using ((id = (select auth.uid())))
  with check ((id = (select auth.uid())));
alter policy "creators manage own recording drafts" on public.recording_drafts
  using ((creator_id = (select auth.uid())))
  with check (((creator_id = (select auth.uid())) AND (company_id = current_company_id())));
alter policy "creators comment own assignment submissions" on public.review_events
  with check (((author_id = (select auth.uid())) AND (action = 'comment'::text) AND (EXISTS ( SELECT 1
   FROM (submissions s
     JOIN assignments a ON ((a.id = s.assignment_id)))
  WHERE ((s.id = review_events.submission_id) AND (s.creator_id = (select auth.uid())) AND (a.creator_id = (select auth.uid())) AND (a.company_id = current_company_id()))))));
alter policy "creators comment own submissions" on public.review_events
  with check (((author_id = (select auth.uid())) AND (action = 'comment'::text) AND (EXISTS ( SELECT 1
   FROM (submissions s
     JOIN content_tasks t ON ((t.id = s.task_id)))
  WHERE ((s.id = review_events.submission_id) AND (s.creator_id = (select auth.uid())) AND (t.company_id = current_company_id()) AND (t.assigned_to = (select auth.uid())))))));
alter policy "signed_agreements_read" on public.signed_agreements
  using (((creator_id = (select auth.uid())) OR is_platform_admin() OR ((company_id = current_company_id()) AND is_campaign_manager())));
alter policy "creators insert own submission segments" on public.submission_segments
  with check (((company_id = current_company_id()) AND (EXISTS ( SELECT 1
   FROM submissions s
  WHERE ((s.id = submission_segments.submission_id) AND (s.creator_id = (select auth.uid())))))));
alter policy "creators insert assignment submissions" on public.submissions
  with check (((creator_id = (select auth.uid())) AND (EXISTS ( SELECT 1
   FROM assignments a
  WHERE ((a.id = submissions.assignment_id) AND (a.creator_id = (select auth.uid())) AND (a.company_id = current_company_id()))))));
alter policy "creators insert own submissions" on public.submissions
  with check (((creator_id = (select auth.uid())) AND (EXISTS ( SELECT 1
   FROM content_tasks t
  WHERE ((t.id = submissions.task_id) AND (t.company_id = current_company_id()) AND (t.assigned_to = (select auth.uid())))))));
alter policy "terms_acceptances_read" on public.terms_acceptances
  using (((user_id = (select auth.uid())) OR is_platform_admin()));
alter policy "user_blocks_delete" on public.user_blocks
  using ((blocker_id = (select auth.uid())));
alter policy "user_blocks_insert" on public.user_blocks
  with check ((blocker_id = (select auth.uid())));
alter policy "user_blocks_select" on public.user_blocks
  using (((blocker_id = (select auth.uid())) OR is_platform_admin()));
alter policy "creators read own ledger" on public.wallet_ledger
  using ((creator_id = (select auth.uid())));

-- 4. Trigger functions are not API functions
revoke execute on function public.archive_signed_agreement() from public, anon, authenticated;
revoke execute on function public.assignments_slot_on_submit() from public, anon, authenticated;
revoke execute on function public.attribution_links_refresh_signups() from public, anon, authenticated;
revoke execute on function public.bump_company_activity() from public, anon, authenticated;
revoke execute on function public.cancel_updates_on_removal() from public, anon, authenticated;
revoke execute on function public.clear_unstarted_assignments_on_removal() from public, anon, authenticated;
revoke execute on function public.companies_seed_post_types() from public, anon, authenticated;
revoke execute on function public.conversion_daily_from_first_post() from public, anon, authenticated;
revoke execute on function public.create_general_chat() from public, anon, authenticated;
revoke execute on function public.demo_accept_application() from public, anon, authenticated;
revoke execute on function public.demo_approve_account() from public, anon, authenticated;
revoke execute on function public.end_agreement_on_removal() from public, anon, authenticated;
revoke execute on function public.enforce_active_company_membership() from public, anon, authenticated;
revoke execute on function public.enforce_company_update_permissions() from public, anon, authenticated;
revoke execute on function public.ensure_membership_for_active_company() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.library_brief_request_copies() from public, anon, authenticated;
revoke execute on function public.marketplace_applications_guard() from public, anon, authenticated;
revoke execute on function public.notify_brief_published() from public, anon, authenticated;
revoke execute on function public.notify_lead_created() from public, anon, authenticated;
revoke execute on function public.notify_scout_request_created() from public, anon, authenticated;
revoke execute on function public.notify_terms_request() from public, anon, authenticated;
revoke execute on function public.protect_platform_admin_role() from public, anon, authenticated;
revoke execute on function public.reassign_active_company_on_removal() from public, anon, authenticated;
revoke execute on function public.refresh_unsigned_agreements() from public, anon, authenticated;
revoke execute on function public.require_agreement_to_submit() from public, anon, authenticated;
revoke execute on function public.require_legal_before_signing() from public, anon, authenticated;
revoke execute on function public.signed_agreements_lock() from public, anon, authenticated;
revoke execute on function public.stamp_assignment_terms() from public, anon, authenticated;
revoke execute on function public.stamp_signature() from public, anon, authenticated;
revoke execute on function public.stamp_stripe_connected_at() from public, anon, authenticated;
revoke execute on function public.start_brief_week_on_first_post() from public, anon, authenticated;
revoke execute on function public.sync_profile_from_membership() from public, anon, authenticated;

-- 5. Keep a week of cron history
delete from cron.job_run_details where end_time < now() - interval '7 days';
select cron.schedule(
  'noni-prune-cron-history',
  '15 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$
);
