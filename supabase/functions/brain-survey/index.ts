// The onboarding survey: the ten founder questions (and one optional one for
// business software), each with a draft answer taken from the scan and the
// source it came from, so the person confirms or corrects instead of
// composing. Campaign managers and admins read; answering needs a company
// admin or the manage_brand permission.
//
// POST { action: 'get' }
//   200 { survey: { step, updated_at, completed_at },
//         questions: [{ key, question, hint, why, optional, accepts: string[],
//           suggestion: { text, fact_ids: string[], sources: [{ title, url, kind, excerpt }] } | null,
//           answer: { answer, answered_by, answered_at, fact_ids: string[] } | null }],
//         coverage: number, missing: string[] }
// POST { action: 'answer', key, answer, step?: number }
//   200 { answer: { answer, answered_by, answered_at, fact_ids }, facts: BrainFact[],
//         conflicts: number, extract_error: string | null, coverage, missing,
//         references: [{ url, stance: 'liked' | 'disliked' }] }
//   The answer is saved even when extract_error is set; its records arrive
//   with the next brain-ingest run. For the `voice` question, the TikTok and
//   Instagram links in the answer are analysed in the background after the
//   response; each one that can be read becomes a liked or disliked reference
//   in the brain (see _shared/ai/voiceReferences.ts). `references` lists them.
// POST { action: 'save_step', step: number }     200 { ok: true }
// POST { action: 'complete' }                    200 { completed_at, coverage, missing }
// POST { action: 'snapshot', rebuild?: boolean }  200 { snapshot: CompanySnapshot | null }
//   The short summary of the company (what it sells, who it is for, core
//   features, the viral one). Built when missing and there are records.
// POST { action: 'snapshot_settle', part, index?, decision: 'confirm'|'dismiss', title?, text? }
//   200 { snapshot }
// Errors: 4xx/5xx { error }.

import {
  buildCompanySnapshot,
  ensureSnapshotShorts,
  computeCoverage,
  loadCompanySnapshot,
  settleSnapshotItem,
  type SnapshotPart,
  loadLiveFacts,
  recordSurveyAnswer,
  type SurveyAnswer,
  type SurveySuggestion,
  SURVEY_QUESTIONS,
} from '../_shared/ai/brain.ts';
import { aiCompany } from '../_shared/ai/spend.ts';
import { brainCaller, errorResponse, text } from '../_shared/ai/brainHttp.ts';
import { analyzeVoiceReferences, parseVoiceReferences } from '../_shared/ai/voiceReferences.ts';
import { askClaude, jsonResponse, parseClaudeJson } from '../_shared/wp8.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

Deno.serve(async (req) => {
  const caller = await brainCaller(req);
  if (caller instanceof Response) return caller;
  aiCompany(caller.companyId);
  const { admin, companyId, userId, body } = caller;
  const action = text(body.action) || 'get';
  const coverage = async () => computeCoverage(await loadLiveFacts(admin, companyId), new Date());
  const nowIso = () => new Date().toISOString();
  try {
    if (action === 'get') {
      const { data: row } = await admin.from('brain_survey').select('*').eq('company_id', companyId).maybeSingle();
      const answers = (row?.answers ?? {}) as Record<string, SurveyAnswer>;
      const suggestions = (row?.suggestions ?? {}) as Record<string, SurveySuggestion>;
      return jsonResponse({
        survey: { step: row?.step ?? 0, updated_at: row?.updated_at ?? null, completed_at: row?.completed_at ?? null },
        questions: SURVEY_QUESTIONS.map((q) => ({
          key: q.key,
          question: q.question,
          hint: q.hint,
          why: q.why,
          optional: q.optional,
          accepts: q.accepts,
          suggestion: suggestions[q.key] ?? null,
          answer: answers[q.key] ?? null,
        })),
        ...(await coverage()),
      });
    }
    if (action === 'snapshot') {
      const existing = body.rebuild === true ? null : await loadCompanySnapshot(admin, companyId);
      if (existing) {
        return jsonResponse({ snapshot: caller.canWrite ? await ensureSnapshotShorts(admin, companyId, existing) : existing });
      }
      if (!caller.canWrite) return jsonResponse({ snapshot: null });
      return jsonResponse({ snapshot: await buildCompanySnapshot(admin, companyId) });
    }
    // What creators copy onto their new accounts, suggested from the confirmed
    // summary: a niche, three handle words, the tail of the profile name and a
    // bio. Nothing is saved here; the company reads it on Set up creators,
    // fixes it and saves. null when there is no summary to write it from.
    if (action === 'account_template') {
      const snapshot = await loadCompanySnapshot(admin, companyId);
      if (!snapshot) return jsonResponse({ template: null });
      const line = (label: string, item: { title?: string; text?: string } | null | undefined) =>
        item ? `${label}: ${[item.title, item.text].filter(Boolean).join('. ')}` : '';
      const about = [
        line('Sells', snapshot.sells),
        line('For', snapshot.audience),
        line('Hook', snapshot.viral),
        ...(snapshot.features ?? []).slice(0, 4).map((f) => line('Does', f)),
      ].filter(Boolean).join('\n');
      const raw = await askClaude(
        'You set up social accounts for creators who post short videos about a topic on TikTok and Instagram. ' +
          'The accounts are the creator\'s own and are about the TOPIC the product serves, never an ad for the product, and never name the company. ' +
          'Answer with JSON only, no prose: {"niche": string, "handle_words": [string, string, string], "name_tail": string, "bio": string}. ' +
          'niche: the topic in 2 or 3 plain lowercase words, the way a person would search it ("college recruitment"). ' +
          'handle_words: three tokens a creator joins with their first name to make a username, lowercase letters and digits only, no spaces. They are the plain words people in this niche already search and say, nothing invented. ' +
          'First: the niche itself as one joined token, 8 to 17 characters ("collegerecruiting"). Second: the shortest insider tag for the niche, 2 to 8 characters ("d1"). Third: one plain word for the topic, 5 to 12 characters ("recruiting"). ' +
          'It reads like "collegerecruiting", "d1withelan". Never slang or nicknames ("footy", "footie", "baller"), never a phrase, slogan or benefit ("onyourown", "getrecruitedfast", "soccerpath"), never the sport or topic misspelled or made cute, never the company or product name. ' +
          'name_tail: the topic in Title Case for a profile name, at most 24 characters ("College Recruiting"). ' +
          'bio: at most 140 characters over two short lines split by a newline, first person, plain words, says who the creator helps and what they post. No emoji, no hashtags, no dashes.',
        about,
        400,
        { companyId },
      );
      const out = parseClaudeJson<{ niche?: unknown; handle_words?: unknown; name_tail?: unknown; bio?: unknown }>(raw);
      const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
      const words = (Array.isArray(out.handle_words) ? out.handle_words : [])
        .map((w) => str(w, 20).toLowerCase().replace(/[^a-z0-9]/g, ''))
        .filter((w) => w.length >= 2)
        .slice(0, 3);
      return jsonResponse({
        template: {
          niche: str(out.niche, 40).toLowerCase(),
          handle_words: words,
          name_tail: str(out.name_tail, 24),
          bio: str(out.bio, 150),
        },
      });
    }
    if (!caller.canWrite) return jsonResponse({ error: 'forbidden' }, 403);

    if (action === 'answer') {
      const key = text(body.key);
      // The answer is stored before this returns; its records are made in the
      // background so the person moves on at once.
      const out = await recordSurveyAnswer(admin, companyId, key, text(body.answer), userId, {}, {
        background: (work) => EdgeRuntime.waitUntil(work),
      });
      if (typeof body.step === 'number') {
        await admin.from('brain_survey').update({ step: body.step, updated_at: nowIso() }).eq('company_id', companyId);
      }
      const references = key === 'voice' ? parseVoiceReferences(text(body.answer)) : [];
      if (references.length) {
        // Each analysis takes a minute or more; the answer does not wait for them.
        EdgeRuntime.waitUntil(
          analyzeVoiceReferences(admin, companyId, references, { surveySourceId: out.source.id, userId }).catch((e) =>
            console.error('brain-survey voice references failed:', e instanceof Error ? e.message : e)
          ),
        );
      }
      const { data: row } = await admin.from('brain_survey').select('answers').eq('company_id', companyId).maybeSingle();
      return jsonResponse({
        answer: ((row?.answers ?? {}) as Record<string, SurveyAnswer>)[key] ?? null,
        facts: out.facts,
        conflicts: out.conflicts,
        extract_error: out.extractError,
        references: references.map((r) => ({ url: r.url, stance: r.stance })),
        ...(await coverage()),
      });
    }
    if (action === 'snapshot_settle') {
      const part = text(body.part) as SnapshotPart;
      if (!['sells', 'audience', 'features', 'viral'].includes(part)) return jsonResponse({ error: 'Unknown part' }, 400);
      const decision = text(body.decision) === 'dismiss' ? 'dismiss' : 'confirm';
      const snapshot = await settleSnapshotItem(
        admin,
        companyId,
        {
          part,
          index: typeof body.index === 'number' ? body.index : undefined,
          action: decision,
          title: typeof body.title === 'string' ? body.title : undefined,
          text: typeof body.text === 'string' ? body.text : undefined,
          note: typeof body.note === 'string' ? body.note : undefined,
        },
        userId,
      );
      return jsonResponse({ snapshot });
    }
    if (action === 'save_step') {
      if (typeof body.step !== 'number') return jsonResponse({ error: 'step is required' }, 400);
      const { error } = await admin
        .from('brain_survey')
        .upsert({ company_id: companyId, step: body.step, updated_at: nowIso() }, { onConflict: 'company_id' });
      if (error) return jsonResponse({ error: error.message }, 500);
      return jsonResponse({ ok: true });
    }
    if (action === 'complete') {
      const completedAt = nowIso();
      const { error } = await admin
        .from('brain_survey')
        .upsert({ company_id: companyId, completed_at: completedAt, updated_at: completedAt }, { onConflict: 'company_id' });
      if (error) return jsonResponse({ error: error.message }, 500);
      return jsonResponse({ completed_at: completedAt, ...(await coverage()) });
    }
    return jsonResponse({ error: 'Unknown action' }, 400);
  } catch (err) {
    return errorResponse(err);
  }
});
