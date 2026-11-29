// Makes a fresh sign-in with no Noni account behind it, to walk the app as a
// brand new creator: open the /email route (web build, or noni://email on a
// phone; the login screen has no email link), then the chat, legal details,
// apply to a demo campaign, sign, set up. Run it again for another fresh one.
//
// Usage: (set -a && source .env.local && set +a && npx tsx scripts/new-test-creator.ts [email])

import { randomBytes } from 'crypto';

import { loadEnvLocal } from './env';

declare const process: { env: Record<string, string | undefined>; argv: string[]; exit(code?: number): void };

async function main(): Promise<void> {
  loadEnvLocal();
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error('EXPO_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be in .env.local');
    process.exit(1);
    return;
  }
  const email = (process.argv[2] ?? `creator-test-${Date.now().toString(36)}@usenoni.app`).toLowerCase();
  const password = randomBytes(9).toString('base64url');
  const res = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  const body = await res.text();
  if (!res.ok) {
    console.error(`could not make the account: ${res.status} ${body.slice(0, 300)}`);
    process.exit(1);
    return;
  }
  console.log(`email:    ${email}`);
  console.log(`password: ${password}`);
  console.log('Open /email on the web build (or noni://email on a phone) and sign in: the chat opens.');
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
