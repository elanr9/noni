// The caption a manager's post carries: written from the post itself the
// moment it is saved, so no manager ever types or asks for one. It is the
// point each creator's own caption keeps (post-caption writes those, one per
// post, never these words). Same writer and same rules: never an ad, never a
// repeat of another post's caption.
//
// Called by the manager's app after a guided post is saved with no caption.
//
// Body: { library_brief_id, again? }
//   again   write a new one even when the post has one
// Reply: { caption }  |  { error }
import { adminClient, authenticate, handleCors, jsonResponse } from '../_shared/wp8.ts';
import { aiCompany } from '../_shared/ai/spend.ts';
import { LlmSpendCapError } from '../_shared/ai/llm.ts';
import { loadCompanySnapshot } from '../_shared/ai/brain.ts';
import { isManagerOf } from '../_shared/membership.ts';
import { captionBody, joinCaption, pickHashtags, writeCaption, type CaptionMaterial } from '../_shared/ai/postCaption.ts';

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** Captions of the company's other posts the new one is checked against. */
const TAKEN_LIMIT = 80;

/** A post's clips as what is on screen and what is said. */
function clipTexts(clips: unknown): { onScreen: string[]; said: string } {
  const onScreen: string[] = [];
  const said: string[] = [];
  for (const c of list(clips)) {
    if (!isRec(c)) continue;
    const texts = isRec(c.doc) ? list(c.doc.texts).map((t) => (isRec(t) ? str(t.text) : '')).filter(Boolean) : [];
    if (texts.length) onScreen.push(...texts);
    else if (str(c.onScreen)) onScreen.push(str(c.onScreen));
    if (str(c.text)) said.push(str(c.text));
  }
  return { onScreen, said: said.join(' ') };
}

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;
  const admin = adminClient();
  const caller = await authenticate(req, admin);
  if (!caller) return jsonResponse({ error: 'unauthorized' }, 401);
  const body = ((await req.json().catch(() => null)) ?? {}) as Rec;
  const id = str(body.library_brief_id).slice(0, 80);
  if (!id) return jsonResponse({ error: 'library_brief_id is required' }, 400);

  const { data: row } = await admin.from('library_briefs').select('id, company_id, kind, title, notes, caption, tags, clips, g, lt').eq('id', id).maybeSingle();
  if (!row) return jsonResponse({ error: 'not found' }, 404);
  const lib = row as Rec;
  const companyId = lib.company_id as string;
  const manager = caller.kind === 'cron' || (caller.kind === 'user' && (await isManagerOf(admin, caller.userId, companyId, caller.platformAdmin)));
  if (!manager) return jsonResponse({ error: 'not found' }, 404);

  const current = str(lib.caption);
  const again = body.again === true;
  if (current && !again) return jsonResponse({ caption: current });

  try {
    aiCompany(companyId);
    const [companyRes, profileRes, snapshot, takenRes, postsRes] = await Promise.all([
      admin.from('companies').select('name, settings').eq('id', companyId).maybeSingle(),
      admin.from('brand_profiles').select('hashtag_bank').eq('company_id', companyId).maybeSingle(),
      loadCompanySnapshot(admin, companyId).catch(() => null),
      admin.from('library_briefs').select('caption').eq('company_id', companyId).neq('id', id).not('caption', 'is', null).order('updated_at', { ascending: false }).limit(TAKEN_LIMIT),
      admin.from('assignments').select('caption').eq('company_id', companyId).not('caption', 'is', null).order('created_at', { ascending: false }).limit(TAKEN_LIMIT),
    ]);
    const company = (companyRes.data ?? {}) as Rec;
    const settings = isRec(company.settings) ? company.settings : {};
    const g = isRec(lib.g) ? lib.g : {};
    const lt = isRec(lib.lt) ? lib.lt : {};
    const clips = clipTexts(lib.clips);
    const onScreen = clips.onScreen.length ? clips.onScreen : str(lt.onScreen) ? [str(lt.onScreen)] : [];
    // The notes of a post nobody wrote notes for are its script again ("Search: ..."): the clips already say that.
    const notes = /^Search: /.test(str(lib.notes)) ? '' : str(lib.notes);
    const taken = [...list(takenRes.data), ...list(postsRes.data)].map((r) => (isRec(r) ? str(r.caption) : '')).filter(Boolean);

    const m: CaptionMaterial = {
      productName: str(settings.product_name) || str(company.name),
      sells: snapshot?.sells?.text ?? '',
      audience: snapshot?.audience?.text ?? '',
      title: str(lib.title),
      notes: notes || str(g.outlineNote) || str(g.angle),
      onScreen,
      said: clips.said,
      master: captionBody(current),
      phrase: str(g.phrase),
      taken: [...new Set([current, ...taken].filter(Boolean))],
    };
    if (!m.title && !m.onScreen.length && !m.said) return jsonResponse({ error: 'The post has nothing to write a caption from yet.' }, 422);

    const { body: words, rejected } = await writeCaption(m, { companyId });
    if (!words) {
      console.error('brief-caption: nothing passed', id, rejected.map((r) => r.why));
      return jsonResponse({ error: 'No caption could be written. Try again.' }, 502);
    }
    const allowed = [...list((profileRes.data as Rec | null)?.hashtag_bank), ...list(lib.tags), ...list(g.tags)].filter((t): t is string => typeof t === 'string');
    const caption = joinCaption(words, pickHashtags(allowed, `${id}:${again ? words : ''}`, current));
    // Only the caption: the post's own time stays, so no phone takes this for a newer edit of the post.
    let update = admin.from('library_briefs').update({ caption }).eq('id', id).eq('company_id', companyId);
    // Two saves at once for a post with no caption: the first one in wins and both show the same.
    if (!current) update = update.is('caption', null);
    const { data: saved, error } = await update.select('caption');
    if (error) throw new Error(error.message);
    if (!saved?.length) {
      const { data: now } = await admin.from('library_briefs').select('caption').eq('id', id).maybeSingle();
      return jsonResponse({ caption: str((now as Rec | null)?.caption) || caption });
    }
    return jsonResponse({ caption });
  } catch (e) {
    if (e instanceof LlmSpendCapError) return jsonResponse({ error: e.message, code: 'ai_cap' }, 402);
    console.error('brief-caption error:', id, e);
    return jsonResponse({ error: e instanceof Error ? e.message : 'brief-caption failed' }, 500);
  }
});
