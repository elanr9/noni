import type { ImperativeRouter as Router } from 'expo-router';

import type { AppMode } from './active-mode';

type PushData = Record<string, unknown>;

function str(data: PushData, key: string): string | null {
  const v = data[key];
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/**
 * Route a tapped Expo push into the right screen for the active mode.
 */
export function routeNotificationTap(
  router: Router,
  data: PushData,
  mode: AppMode,
): void {
  const event = str(data, 'event');
  const assignmentId = str(data, 'assignment_id');
  const taskId = str(data, 'task_id');
  const creatorId = str(data, 'creator_id');
  const campaignId = str(data, 'campaign_id');

  if (mode === 'admin') {
    // Billing lives on the web console; Settings carries its "Open web console" row.
    if (event === 'credits_low' || event === 'company_topup' || event === 'company_spend') {
      router.push('/(admin)/settings');
      return;
    }
    if (event === 'message' && creatorId) {
      router.push(`/(admin)/chat/${creatorId}`);
      return;
    }
    if (event === 'manager_message') {
      const chatId = str(data, 'chat_id');
      if (chatId) {
        router.push(`/(admin)/messages/${chatId}`);
        return;
      }
    }
    if (event === 'creators_behind') {
      router.push('/(admin)/(tabs)/analytics?tab=posts');
      return;
    }
    if (event === 'creator_behind' && creatorId) {
      router.push(`/(admin)/chat/${creatorId}`);
      return;
    }
    if (event === 'account_submitted') {
      const accountId = str(data, 'account_id');
      if (accountId) {
        router.push(`/(admin)/account-approval/${accountId}`);
        return;
      }
      if (creatorId) {
        router.push(`/(admin)/creator/${creatorId}`);
        return;
      }
    }
    if (event === 'music_pending' && assignmentId) {
      router.push(`/(admin)/music/${assignmentId}`);
      return;
    }
    if (event === 'submitted' || event === 'comment') {
      if (assignmentId) {
        router.push(`/(admin)/review/${assignmentId}`);
        return;
      }
      router.push('/(admin)/(tabs)');
      return;
    }
    if (event === 'milestone') {
      router.push('/(admin)/(tabs)/analytics');
      return;
    }
    // review/[id] loads any state and hands live posts on to brief-post.
    if (event === 'post_live' && assignmentId) {
      router.push(`/(admin)/review/${assignmentId}`);
      return;
    }
    if (campaignId) {
      router.push('/(admin)/(tabs)/briefs');
      return;
    }
    router.push('/(admin)/(tabs)');
    return;
  }

  // Creator mode
  if (event === 'manager_message') {
    const chatId = str(data, 'chat_id');
    if (chatId) {
      router.push(`/(creator)/channel/${chatId}`);
      return;
    }
  }
  if (event === 'message' || event === 'manager_message') {
    router.push('/(creator)/chat');
    return;
  }
  if (
    (event === 'music_approved' || event === 'music_changes') &&
    assignmentId
  ) {
    router.push(`/(creator)/posts/${assignmentId}`);
    return;
  }
  if (event === 'account_decided' || event === 'account_submitted') {
    router.push('/(creator)/(tabs)');
    return;
  }
  // A new brief from the team: open it the way the creator Briefs list does.
  if (event === 'brief_published') {
    const briefId = str(data, 'brief_id');
    const kind = str(data, 'kind');
    const type = str(data, 'type');
    if (!briefId) {
      router.push('/(creator)/briefs');
      return;
    }
    if (kind === 'Guided' && type === 'Slideshow') {
      router.push({ pathname: '/(creator)/slides/[id]', params: { id: briefId } });
    } else if (kind === 'Guided') {
      router.push({ pathname: '/(creator)/capture', params: { mode: 'guided', id: briefId } });
    } else {
      router.push({ pathname: '/(creator)/outline/[id]', params: { id: briefId } });
    }
    return;
  }
  if (event === 'payout_missed') {
    router.push('/(creator)/bank');
    return;
  }
  if (event === 'payout_sent' || event === 'views_earned') {
    router.push('/(creator)/(tabs)/earnings');
    return;
  }
  if (event === 'sign_agreement' || (event !== null && event.startsWith('marketplace_'))) {
    const listingId = str(data, 'listing_id');
    router.push(listingId ? `/(creator)/market/${listingId}` : '/(creator)/(tabs)/market');
    return;
  }
  if (event === 'post_live' || event === 'milestone') {
    const tiktok = str(data, 'tiktok_url');
    const ig = str(data, 'instagram_url');
    if (assignmentId) {
      router.push(`/(creator)/posts/${assignmentId}`);
      return;
    }
    if (event === 'milestone') {
      router.push('/(creator)/(tabs)');
      return;
    }
    if (tiktok || ig) {
      router.push('/(creator)/profile');
      return;
    }
  }
  // The v2 post detail: status, the sent media and, for changes requested,
  // the manager's notes above a Make changes button that resumes the post.
  if (
    event === 'approved' ||
    event === 'changes_requested' ||
    event === 'comment' ||
    event === 'bounty_earned'
  ) {
    if (assignmentId) {
      router.push(`/(creator)/assignment/${assignmentId}`);
      return;
    }
    // Legacy task links (no assignment) have no detail screen left; Home lists the post.
    if (taskId) {
      router.push('/(creator)/(tabs)');
      return;
    }
  }
  if (
    event === 'published' ||
    event === 'due_today' ||
    event === 'overdue' ||
    event === 'streak_bonus' ||
    event === 'streak_progress'
  ) {
    if (assignmentId) {
      router.push(`/(creator)/assignment/${assignmentId}`);
      return;
    }
    router.push('/(creator)/(tabs)');
    return;
  }

  if (assignmentId) {
    router.push(`/(creator)/assignment/${assignmentId}`);
    return;
  }
  router.push('/(creator)/(tabs)');
}
