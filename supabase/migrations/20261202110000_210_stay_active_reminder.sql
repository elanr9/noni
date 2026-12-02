-- 210: stay_active reminder. Creators already posting get a friendly push every
-- other evening to scroll, like, comment and save on their accounts, so their
-- videos keep getting shown (notify-reminders, hour 20 Eastern).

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
    'fix_post',
    'sign_agreement',
    'stay_active'
  ));
