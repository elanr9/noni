// The company side of Get Started (app/(auth)/get-started): the same four
// questions as the website, saved as a lead with no account (edge function
// company-lead), ending on a call with the founders. Companies never sign up
// in the app; ops invites them after the call.

export type LeadField = 'email' | 'company' | 'website' | 'role';

export type LeadAsk = { key: LeadField; ask: (c: { first: string; company: string }) => string; placeholder?: string; options?: string[] };

/** The website's questions, word for word (noni-web components/apply/GetStartedChat). */
export const LEAD_ASKS: LeadAsk[] = [
  { key: 'email', ask: (c) => `What's your work email, ${c.first}?`, placeholder: 'you@company.com' },
  { key: 'company', ask: () => "What's the company called?", placeholder: 'Company name' },
  { key: 'website', ask: (c) => `What's ${c.company || 'the company'}'s website?`, placeholder: 'yourcompany.com' },
  { key: 'role', ask: () => "What's your role there?", options: ['Founder', 'Marketing', 'Growth', 'Something else'] },
];

export const LEAD_DONE = (first: string) => `That's everything, ${first}. Last step: pick a time for a quick call with the founders.`;

/** Company or creator, asked right after the name. The website's words. */
export const askKind = (first: string) => `Nice to meet you, ${first}! Are you a company or a creator?`;
export const KIND_ANSWER = { company: 'A company', creator: 'A creator' } as const;

async function call(body: Record<string, unknown>): Promise<{ id: string; value?: string }> {
  const baseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!baseUrl || !anonKey) throw new Error('Supabase is not configured');
  const res = await fetch(`${baseUrl}/functions/v1/company-lead`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { id?: string; value?: string; error?: string };
  if (!res.ok || !json.id) throw new Error(json.error ?? 'That did not save. Try again.');
  return { id: json.id, value: json.value };
}

/** Saves one answer. The first (the work email) makes the lead. Returns the lead id and the value as stored. */
export function saveLeadAnswer(id: string | null, name: string, field: LeadField, value: string) {
  return call({ action: 'save', id, name, field, value });
}

/** Every question answered: the founders hear about it at once. */
export function finishLead(id: string) {
  return call({ action: 'finish', id });
}

/** The calendar said a time is booked. */
export function markLeadBooked(id: string) {
  return call({ action: 'booked', id });
}
