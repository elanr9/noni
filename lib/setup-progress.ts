// Tells the server which setup step is in hand, so a creator who stops part
// way is reminded by push (migration 225, notify-reminders setupNudges). The
// app already works the step out to draw the path; this only passes it on.
import { supabase } from './supabase';

type Step = { key: string; done: boolean; waiting?: boolean };

const last = new Map<string, string>();

/**
 * Reports the first step not done yet, or that nothing is left. `companyId` is
 * the campaign, or null for the steps done once before any campaign. The same
 * answer is not sent twice in a session.
 */
export function reportSetupStep(companyId: string | null, steps: readonly Step[] | null): void {
  if (steps === null) return;
  const next = steps.find((s) => !s.done) ?? null;
  const said = next ? `${next.key}:${next.waiting === true}` : 'done';
  const where = companyId ?? 'person';
  if (last.get(where) === said) return;
  last.set(where, said);
  void supabase
    .rpc('report_setup_step' as never, { p_company: companyId, p_step: next?.key ?? null, p_waiting: next?.waiting === true } as never)
    .then(({ error }) => {
      // Said again next time if it did not land.
      if (error) last.delete(where);
    });
}
