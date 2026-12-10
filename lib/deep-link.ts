import type { ImperativeRouter as Router } from 'expo-router';

import type { AppMode } from './active-mode';

/**
 * Deep link grammar (mirrors supabase/functions/_shared/deep-link.ts):
 *
 *   noni://<role>/<company_id>/<screen>[/<id>]
 *
 * role   creator | manager
 * screen creator: home | posts | chat | profile | earnings | bank | assignment/<id> | post/<id>
 *                 | posts/<id> | channel/<id> | briefs[/<id>] | market[/<listing id>]
 *                 | agreement/<update id> | noni (the thread with Noni, any company id)
 *        manager: home | settings | analytics | posts | briefs | market[/<creator id>] | review/<id>
 *                 | chat/<id> | messages/<id> | account-approval/<id>
 *                 | creator/<id> | music/<id> | link-post/<id>
 *                 | brief-import/<id> | views/<view flag id>
 */
export type DeepLinkRole = 'creator' | 'manager';

export type DeepLink = {
  role: DeepLinkRole;
  companyId: string;
  screen: string;
  id: string | null;
};

const SCHEME = 'noni://';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEGMENT = /^[a-z0-9-]+$/;

export function parseDeepLink(raw: unknown): DeepLink | null {
  if (typeof raw !== 'string' || !raw.startsWith(SCHEME)) return null;
  const parts = raw.slice(SCHEME.length).split('/').filter((p) => p.length > 0);
  if (parts.length < 3 || parts.length > 4) return null;
  const [role, companyId, screen, id] = parts;
  if (role !== 'creator' && role !== 'manager') return null;
  if (!UUID.test(companyId)) return null;
  if (!SEGMENT.test(screen)) return null;
  if (id !== undefined && !SEGMENT.test(id)) return null;
  return { role, companyId, screen, id: id ?? null };
}

export function modeForDeepLink(link: DeepLink): AppMode {
  return link.role === 'manager' ? 'admin' : 'creator';
}

const CREATOR_ROOT = '/(creator)';
const MANAGER_ROOT = '/(admin)';

/** Expo Router href for a parsed link. Unknown screens land on the role's home. */
export function routeForDeepLink(link: DeepLink): string {
  const { screen, id } = link;
  if (link.role === 'creator') {
    if (screen === 'home') return `${CREATOR_ROOT}/(tabs)`;
    // The posts list lives on Profile; Earnings is its own tab.
    if ((screen === 'posts' && !id) || screen === 'profile') return `${CREATOR_ROOT}/profile`;
    if (screen === 'earnings') return `${CREATOR_ROOT}/(tabs)/earnings`;
    if (screen === 'bank') return `${CREATOR_ROOT}/bank`;
    if (screen === 'market') return id ? `${CREATOR_ROOT}/market/${id}` : `${CREATOR_ROOT}/(tabs)/market`;
    // A company changed its terms: the new agreement to sign.
    if (screen === 'agreement' && id) return `${CREATOR_ROOT}/agreement/${id}`;
    if (screen === 'chat') return `${CREATOR_ROOT}/chat`;
    if (screen === 'noni') return `${CREATOR_ROOT}/noni-chat`;
    if (screen === 'briefs') return id ? `${CREATOR_ROOT}/open-brief/${id}` : `${CREATOR_ROOT}/briefs`;
    if (id && (screen === 'assignment' || screen === 'posts' || screen === 'channel')) {
      return `${CREATOR_ROOT}/${screen}/${id}`;
    }
    // post/<id> is the legacy task link; the v2 post detail opens by assignment.
    if (id && screen === 'post') return `${CREATOR_ROOT}/assignment/${id}`;
    return `${CREATOR_ROOT}/(tabs)`;
  }
  if (screen === 'home') return `${MANAGER_ROOT}/(tabs)`;
  if (screen === 'settings') return `${MANAGER_ROOT}/settings`;
  // Views that look bought: Review, with that flag open.
  if (screen === 'views') return id ? `${MANAGER_ROOT}/(tabs)?flag=${id}` : `${MANAGER_ROOT}/(tabs)`;
  // A creator applied: their application opens, whole profile and the decision.
  if (screen === 'market' && id) return `${MANAGER_ROOT}/review/applicant/${id}`;
  // Who is posting this week: Home, opened on Posts.
  if (screen === 'posts') return `${MANAGER_ROOT}/(tabs)/analytics?tab=posts`;
  if (screen === 'analytics' || screen === 'briefs' || screen === 'market') return `${MANAGER_ROOT}/(tabs)/${screen}`;
  // Week links predate the Briefs library; they land on the tab.
  if (screen === 'week') return `${MANAGER_ROOT}/(tabs)/briefs`;
  // An Add link post that finished writing: opens on the written post.
  if (screen === 'link-post') return id ? `${MANAGER_ROOT}/reference-brief?job=${id}` : `${MANAGER_ROOT}/(tabs)/briefs`;
  // An uploaded brief whose posts finished writing: opens on the posts.
  if (screen === 'brief-import') return id ? `${MANAGER_ROOT}/import-brief?job=${id}` : `${MANAGER_ROOT}/(tabs)/briefs`;
  if (
    id &&
    (screen === 'review' ||
      screen === 'chat' ||
      screen === 'messages' ||
      screen === 'account-approval' ||
      screen === 'creator' ||
      screen === 'music')
  ) {
    return `${MANAGER_ROOT}/${screen}/${id}`;
  }
  return `${MANAGER_ROOT}/(tabs)`;
}

export type OpenDeepLinkOptions = {
  link: DeepLink;
  activeCompanyId: string | null;
  /** Server-side switch (rpc set_active_company); resolves once the profile is refetched. */
  switchCompany: (companyId: string) => Promise<unknown>;
  router: Pick<Router, 'push'>;
};

/** Switches the active company when the link points elsewhere, then navigates. */
export async function openDeepLink(options: OpenDeepLinkOptions): Promise<string> {
  const { link, activeCompanyId, switchCompany, router } = options;
  // A creator's Market links name a company they have not joined yet: no switch.
  const personal = link.role === 'creator' && (link.screen === 'market' || link.screen === 'noni');
  if (!personal && link.companyId !== activeCompanyId) {
    await switchCompany(link.companyId);
  }
  const href = routeForDeepLink(link);
  router.push(href as never);
  return href;
}
