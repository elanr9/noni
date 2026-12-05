-- 221: daily_posts_last reminder. Creators still short of today's posts at 21
-- Eastern get a last call that says how many are left (notify-reminders).
-- The manager's 19:00 push reuses the existing creator_behind kind.

alter table public.creator_reminders drop constraint if exists creator_reminders_kind_check;
alter table public.creator_reminders
  add constraint creator_reminders_kind_check
  check (kind in (
    'due_today',
    'overdue',
    'creator_behind',
    'account_warmup',
    'slot_0',
    'slot_1',
    'slot_2',
    'afternoon_nudge',
    'posts_ready',
    'daily_posts',
    'daily_posts_evening',
    'daily_posts_last',
    'fix_post',
    'sign_agreement',
    'stay_active'
  ));
