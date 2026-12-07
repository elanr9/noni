// Sets up Noni LLC's own Stripe account, and checks it.
//
// Noni used to bill from a Stripe account shared with other products and
// owned by another company. This makes everything Noni needs on the LLC's
// account: the plan prices (found by lookup key, so the site needs no price
// ids), the in-house coupon, and the one webhook the website listens on.
//
//   npx tsx scripts/stripe-setup.ts            check only, changes nothing
//   npx tsx scripts/stripe-setup.ts --apply    make what is missing
//
// Key: NONI_STRIPE_KEY in .env.local (never committed), the secret key of the
// LLC's account. A sandbox key works too, for a dry run.
//
// Safe to repeat: products have fixed ids, prices are found by lookup key, the
// webhook by its address. Nothing that exists is changed or removed.
//
// The webhook's signing secret is shown by Stripe once, when the endpoint is
// made. It is written to ~/.noni/stripe-webhook-secret (owner only) and never
// printed.

import { chmodSync, mkdirSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { loadEnvLocal } from './env';

declare const process: { env: Record<string, string | undefined>; argv: string[]; exit(code: number): never };

/** The shared account Noni is moving off. This script never writes to it. */
const OLD_ACCOUNT = 'acct_1RL8Q0JxQNpSGv9h';

const WEBHOOK_URL = 'https://www.usenoni.app/api/stripe/webhook';
/** What noni-web/src/app/api/stripe/webhook/route.ts handles. */
const WEBHOOK_EVENTS = [
  'checkout.session.completed',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
  'invoice.voided',
  'invoice.marked_uncollectible',
];
/** The API version noni-web's Stripe SDK (stripe 22.5) is written against. */
const WEBHOOK_API_VERSION = '2026-07-29.dahlia';

const PRODUCTS = [
  { id: 'noni_starter', name: 'Noni Starter' },
  { id: 'noni_premium', name: 'Noni Premium' },
  { id: 'noni_managed', name: 'Noni Done for You' },
] as const;

/** Lookup key = the plan name in noni-web/src/lib/plans.ts. Cents per period. */
const PRICES = [
  { key: 'starter_monthly', product: 'noni_starter', cents: 22500, interval: 'month' },
  { key: 'starter_annual', product: 'noni_starter', cents: 210000, interval: 'year' },
  { key: 'premium_monthly', product: 'noni_premium', cents: 35000, interval: 'month' },
  { key: 'premium_annual', product: 'noni_premium', cents: 300000, interval: 'year' },
  { key: 'managed_monthly', product: 'noni_managed', cents: 100000, interval: 'month' },
  { key: 'managed_annual', product: 'noni_managed', cents: 500000, interval: 'year' },
] as const;

/** 100% off Premium for the one company Noni's owners run themselves. */
const COUPON = { id: 'NONI_INHOUSE_PREMIUM_100', code: 'INKBOUND100', product: 'noni_premium' };

type Json = Record<string, any>;

let key = '';

function encode(value: unknown, prefix: string, out: URLSearchParams): void {
  if (value === undefined || value === null) return;
  if (Array.isArray(value)) value.forEach((v, i) => encode(v, `${prefix}[${i}]`, out));
  else if (typeof value === 'object') for (const [k, v] of Object.entries(value as Json)) encode(v, prefix ? `${prefix}[${k}]` : k, out);
  else out.append(prefix, String(value));
}

async function stripe(method: 'GET' | 'POST', path: string, params?: Json): Promise<Json> {
  const form = new URLSearchParams();
  encode(params ?? {}, '', form);
  const query = method === 'GET' && [...form].length ? `?${form}` : '';
  const res = await fetch(`https://api.stripe.com/v1${path}${query}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: method === 'POST' ? form : undefined,
  });
  return (await res.json()) as Json;
}

const dollars = (cents: number) => `$${(cents / 100).toLocaleString('en-US')}`;

let missing = 0;
let byHand = 0;
const ok = (line: string) => console.log(`  ok       ${line}`);
const made = (line: string) => console.log(`  made     ${line}`);
const need = (line: string) => {
  missing += 1;
  console.log(`  MISSING  ${line}`);
};
const hand = (line: string) => {
  byHand += 1;
  console.log(`  BY HAND  ${line}`);
};

async function main(): Promise<void> {
  loadEnvLocal();
  key = process.env.NONI_STRIPE_KEY ?? '';
  const apply = process.argv.includes('--apply');
  if (!key) {
    console.error('Set NONI_STRIPE_KEY in .env.local: the secret key of the Noni LLC Stripe account.');
    process.exit(1);
  }
  const live = key.includes('_live_');

  // ── The account ──
  const account = await stripe('GET', '/account');
  if (account.error) {
    console.error(`Stripe refused the key: ${account.error.message}`);
    process.exit(1);
  }
  if (account.id === OLD_ACCOUNT) {
    console.error('This key belongs to the old shared account (Inkbound Co). Use the Noni LLC account key.');
    process.exit(1);
  }
  const legalName = account.company?.name ?? account.business_profile?.name ?? '(no name)';
  console.log(`\nAccount ${account.id}: ${legalName}, ${account.business_type ?? 'type not set'}, ${live ? 'LIVE' : 'sandbox'}${apply ? '' : ' (check only)'}\n`);

  if (account.charges_enabled) ok('can take payments');
  else hand('cannot take payments yet: finish activation in the Stripe Dashboard');
  if (account.payouts_enabled) ok('can pay out to the bank');
  else hand('payouts to the bank are off: add and verify the LLC bank account');
  const due = [...(account.requirements?.currently_due ?? []), ...(account.requirements?.past_due ?? [])];
  if (due.length) hand(`Stripe still asks for: ${due.join(', ')}`);
  const bank = (account.external_accounts?.data ?? []).find((b: Json) => b.object === 'bank_account' && b.default_for_currency);
  if (!bank) hand('no default bank account');
  else if (bank.status === 'errored') hand(`bank ${bank.bank_name} ...${bank.last4} is errored: payouts to it fail`);
  else ok(`bank ${bank.bank_name} ...${bank.last4}`);
  const descriptor = account.settings?.payments?.statement_descriptor;
  if (descriptor && /noni/i.test(descriptor)) ok(`card statements read ${descriptor}`);
  else hand(`card statements read "${descriptor ?? 'nothing'}": set it to NONI in Settings, Business, Public details`);
  const schedule = account.settings?.payouts?.schedule;
  if (schedule?.interval === 'daily') ok('payouts to the bank run daily');
  else hand(`payouts to the bank run ${schedule?.interval ?? 'on an unknown schedule'}: set daily, so budget money reaches the bank that pays creators`);

  // ── Plans ──
  for (const p of PRODUCTS) {
    const found = await stripe('GET', `/products/${p.id}`);
    if (!found.error) ok(`product ${p.name}`);
    else if (apply) {
      const created = await stripe('POST', '/products', { id: p.id, name: p.name, metadata: { app: 'noni' } });
      if (created.error) throw new Error(`product ${p.id}: ${created.error.message}`);
      made(`product ${p.name}`);
    } else need(`product ${p.name}`);
  }
  for (const p of PRICES) {
    const found = await stripe('GET', '/prices', { lookup_keys: [p.key], active: true, limit: 1 });
    const price = found.data?.[0];
    if (price) {
      if (price.unit_amount === p.cents && price.recurring?.interval === p.interval) ok(`price ${p.key} ${dollars(p.cents)} a ${p.interval}`);
      else hand(`price ${p.key} is ${dollars(price.unit_amount)} a ${price.recurring?.interval}, expected ${dollars(p.cents)} a ${p.interval}: left as it is`);
    } else if (apply) {
      const created = await stripe('POST', '/prices', {
        product: p.product,
        currency: 'usd',
        unit_amount: p.cents,
        recurring: { interval: p.interval },
        lookup_key: p.key,
        metadata: { app: 'noni', plan: p.key },
      });
      if (created.error) throw new Error(`price ${p.key}: ${created.error.message}`);
      made(`price ${p.key} ${dollars(p.cents)} a ${p.interval}`);
    } else need(`price ${p.key} ${dollars(p.cents)} a ${p.interval}`);
  }

  // ── In-house coupon ──
  const coupon = await stripe('GET', `/coupons/${COUPON.id}`);
  if (!coupon.error) ok(`coupon ${COUPON.id}`);
  else if (apply) {
    const created = await stripe('POST', '/coupons', {
      id: COUPON.id,
      name: 'Noni Premium, in-house 100% off',
      percent_off: 100,
      duration: 'forever',
      applies_to: { products: [COUPON.product] },
      metadata: { app: 'noni', purpose: 'in_house' },
    });
    if (created.error) throw new Error(`coupon: ${created.error.message}`);
    made(`coupon ${COUPON.id}`);
  } else need(`coupon ${COUPON.id}`);
  const promos = await stripe('GET', '/promotion_codes', { code: COUPON.code, limit: 1 });
  if (promos.data?.[0]) ok(`promo code ${COUPON.code}${promos.data[0].active ? '' : ' (used up)'}`);
  else if (apply) {
    const created = await stripe('POST', '/promotion_codes', {
      promotion: { type: 'coupon', coupon: COUPON.id },
      code: COUPON.code,
      max_redemptions: 1,
      metadata: { app: 'noni', purpose: 'in_house' },
    });
    if (created.error) throw new Error(`promo code: ${created.error.message}`);
    made(`promo code ${COUPON.code}, one use`);
  } else need(`promo code ${COUPON.code}`);

  // ── Webhook ──
  const hooks = await stripe('GET', '/webhook_endpoints', { limit: 100 });
  const hook = (hooks.data ?? []).find((h: Json) => h.url === WEBHOOK_URL);
  if (hook) {
    const lacks = WEBHOOK_EVENTS.filter((e) => !hook.enabled_events.includes(e) && !hook.enabled_events.includes('*'));
    if (hook.status !== 'enabled') hand(`webhook ${WEBHOOK_URL} is ${hook.status}`);
    else if (lacks.length) hand(`webhook is missing events: ${lacks.join(', ')}`);
    else ok(`webhook ${WEBHOOK_URL}`);
  } else if (apply) {
    const created = await stripe('POST', '/webhook_endpoints', {
      url: WEBHOOK_URL,
      enabled_events: WEBHOOK_EVENTS,
      api_version: WEBHOOK_API_VERSION,
      description: 'Noni website: plans and creator budget invoices',
    });
    if (created.error) throw new Error(`webhook: ${created.error.message}`);
    const dir = join(homedir(), '.noni');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, live ? 'stripe-webhook-secret' : 'stripe-webhook-secret-sandbox');
    writeFileSync(file, `${created.secret}\n`, { mode: 0o600 });
    chmodSync(file, 0o600);
    made(`webhook ${WEBHOOK_URL}`);
    hand(`its signing secret is in ${file}: set it as STRIPE_WEBHOOK_SECRET in Vercel`);
  } else need(`webhook ${WEBHOOK_URL}`);

  // ── Things only the Dashboard can switch on ──
  const portal = await stripe('GET', '/billing_portal/configurations', { is_default: true, limit: 1 });
  if (portal.data?.[0]) ok('billing portal (company invoices and card)');
  else hand('billing portal has no saved settings: open Settings, Billing, Customer portal and press Save');
  const identity = await stripe('GET', '/identity/verification_sessions', { limit: 1 });
  if (!identity.error) ok('Stripe Identity answers (creator ID check)');
  else hand(`Stripe Identity is not on: ${identity.error.message}`);
  hand('Connect OAuth cannot be read by a key: in Settings, Connect, turn on OAuth for Standard accounts, add redirects https://www.usenoni.app/api/stripe/connect and https://usenoni.app/api/stripe/connect, set the ca_ client id as STRIPE_CONNECT_CLIENT_ID in Vercel');

  console.log(`\n${missing} missing${missing && !apply ? ' (run again with --apply)' : ''}, ${byHand} by hand.\n`);
  if (missing) process.exit(2);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
