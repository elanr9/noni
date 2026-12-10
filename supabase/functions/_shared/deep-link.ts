/**
 * Deep link grammar: noni://<role>/<company_id>/<screen>[/<id>]
 *
 * role    creator | manager
 * screen  creator: home | posts | chat | profile | earnings | bank | assignment/<assignment_id>
 *                  | post/<task_id> | posts/<assignment_id> | channel/<chat_id>
 *         manager: home | settings | analytics | posts | review/<assignment_id>
 *                  | week/<campaign_id> | chat/<creator_id> | messages/<chat_id>
 *                  | account-approval/<account_id> | creator/<profile_id>
 *                  | music/<assignment_id> | link-post/<reference_post_id>
 *                  | brief-import/<import_id> | views/<view_flag_id>
 *
 * The client (lib/deep-link.ts) parses the same grammar and maps it to routes.
 */
export type LinkRole = 'creator' | 'manager';

export type CreatorScreen =
  | 'home'
  | 'posts'
  | 'chat'
  | 'profile'
  | 'earnings'
  | 'bank'
  | 'assignment'
  | 'post'
  | 'channel';

export type ManagerScreen =
  | 'home'
  | 'settings'
  | 'analytics'
  | 'posts'
  | 'review'
  | 'week'
  | 'chat'
  | 'messages'
  | 'account-approval'
  | 'creator'
  | 'music'
  | 'link-post'
  | 'brief-import'
  | 'views';

export function creatorLink(
  companyId: string,
  screen: CreatorScreen,
  id?: string | null,
): string {
  return build('creator', companyId, screen, id);
}

export function managerLink(
  companyId: string,
  screen: ManagerScreen,
  id?: string | null,
): string {
  return build('manager', companyId, screen, id);
}

function build(role: LinkRole, companyId: string, screen: string, id?: string | null): string {
  const base = `noni://${role}/${companyId}/${screen}`;
  return id ? `${base}/${id}` : base;
}
