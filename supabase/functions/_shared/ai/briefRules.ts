// What Noni takes from an uploaded brief, and the part of holding a post to it
// that code can do with certainty.
//
// A brief is read once into an Understanding: the product, every rule kept in
// the document's own words, every fact a creator may repeat, the posts the
// document already holds, and what is missing. The rules are law for every
// post made from the brief:
//
//   chunkText / mergeReads   a long document is read in parts and the parts
//                            are joined here, so nothing in the middle is lost
//   checkRules               the rules that come down to words being there or
//                            not: banned words, required lines, hashtags,
//                            handles, disclosure, how the caption starts
//   enforceRules             the breaks with one right repair, repaired
//
// Rules that need judgement (what must be shown, what may be claimed, tone)
// are checked by a model pass in briefImport.ts.

import type { ApprovedClaim, BriefType, PlanClip } from './contracts.ts';

// ---------------------------------------------------------------- types

export const RULE_KINDS = ['say', 'show', 'never_say', 'never_show', 'tag', 'disclosure', 'cta', 'claim', 'format', 'tone', 'other'] as const;
export type RuleKind = (typeof RULE_KINDS)[number];

/** How a rule's `exact` strings are held to: all there, one there, none there, or not checkable by words. */
export const RULE_NEEDS = ['all', 'one', 'none', 'judge'] as const;
export type RuleNeed = (typeof RULE_NEEDS)[number];

export const RULE_PLACES = ['anywhere', 'spoken', 'screen', 'caption', 'caption_start', 'caption_end'] as const;
export type RulePlace = (typeof RULE_PLACES)[number];

export type Rule = {
  /** "r1", "r2": how a check names the rule it found broken. */
  id: string;
  kind: RuleKind;
  /** The rule in the document's own words. */
  text: string;
  /** Empty when it holds for every post; otherwise which posts, in the document's terms. */
  applies: string;
  need: RuleNeed;
  where: RulePlace;
  /** The words, lines, hashtags or handles the rule is about, exactly as the document writes them. */
  exact: string[];
  /** A rule the manager added or changed on the review page. */
  byManager?: boolean;
};

export const EXAMPLE_KINDS = ['script', 'template', 'idea', 'reference'] as const;
export type ExampleKind = (typeof EXAMPLE_KINDS)[number];

/** A post the document already holds: written out, templated, or described. */
export type Example = {
  /** What the document calls it, so a post can say which one it came from. */
  name: string;
  kind: ExampleKind;
  type: BriefType;
  /** The example itself, in the document's words. */
  text: string;
  link: string;
};

export type Limits = { tagsMin: number; tagsMax: number; secondsMin: number; secondsMax: number; slidesMin: number; slidesMax: number };

export type Gap = { question: string; why: string; answer?: string };

export type Understanding = {
  productName: string;
  product: string;
  audience: string;
  tone: string;
  /** Posts the document asks for; 0 when it does not say. */
  asked: number;
  /**
   * True when the brief gives direction for posts beyond the ones it holds
   * (pillars to cover, formats to use, a call for the creator's own ideas).
   * False when the brief is its posts and nothing more is asked for.
   */
  open: boolean;
  rules: Rule[];
  facts: ApprovedClaim[];
  examples: Example[];
  /** Kinds of post the document wants, each "name: what it is". */
  formats: string[];
  /** Pains, pillars and themes the document names. */
  angles: string[];
  /** Opening lines and hook shapes the document offers. */
  hooks: string[];
  limits: Limits;
  /** What a creator would have to ask before filming. */
  gaps: Gap[];
  /** What was set aside as how the old team worked. */
  leftOut: string[];
  /** How much was read: parts, and whether anything was past what could be read. */
  read: { parts: number; chars: number; cut: boolean };
};

export const NO_LIMITS: Limits = { tagsMin: 0, tagsMax: 0, secondsMin: 0, secondsMax: 0, slidesMin: 0, slidesMax: 0 };

export function emptyUnderstanding(): Understanding {
  return { productName: '', product: '', audience: '', tone: '', asked: 0, open: false, rules: [], facts: [], examples: [], formats: [], angles: [], hooks: [], limits: { ...NO_LIMITS }, gaps: [], leftOut: [], read: { parts: 0, chars: 0, cut: false } };
}

/** One part of the documents as the model read it. Field names are the schema's. */
export type RawRead = {
  readable?: boolean;
  unreadable_reason?: string;
  product_name?: string;
  product?: string;
  audience?: string;
  tone?: string;
  asked?: number;
  wants_more?: boolean;
  rules?: Array<Partial<{ kind: string; text: string; applies: string; need: string; where: string; exact: string[] }>>;
  facts?: Array<Partial<{ wording: string; qualifier: string }>>;
  examples?: Array<Partial<{ name: string; kind: string; type: string; text: string; link: string }>>;
  formats?: string[];
  angles?: string[];
  hooks?: string[];
  tags_min?: number;
  tags_max?: number;
  seconds_min?: number;
  seconds_max?: number;
  slides_min?: number;
  slides_max?: number;
  left_out?: string[];
  gaps?: Array<Partial<{ question: string; why: string }>>;
};

// ---------------------------------------------------------------- limits

export const MAX_RULES = 120;
export const MAX_FACTS = 120;
export const MAX_EXAMPLES = 60;
const MAX_LIST = 40;
const TYPES: BriefType[] = ['Talking Head', 'Greenscreen', 'Slideshow', 'Long Text'];

// ---------------------------------------------------------------- helpers

const clean = (value: unknown, max: number): string => (typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');
const whole = (value: unknown, max: number): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.min(max, Math.round(value)) : 0);
const oneOf = <T extends string>(value: unknown, all: readonly T[], fallback: T): T => (all.includes(value as T) ? (value as T) : fallback);

/** The same text whatever its case, marks or spacing: how two parts of a document are known to say one thing. */
export function sameKey(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9#@$%]+/g, ' ').trim();
}

/** A web address the document gave, or nothing. */
export function tidyLink(value: unknown): string {
  const raw = clean(value, 800).replace(/\s+/g, '');
  if (!/^https?:\/\/[^.\/]+\.[^\/]+/i.test(raw)) return '';
  try {
    return new URL(raw).href;
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------- reading a long document in parts

export const CHUNK_CHARS = 24_000;
export const CHUNK_OVERLAP = 1_200;

/**
 * A long text as parts that each fit one careful read. Parts break on a blank
 * line where there is one, and each starts a little before the last ended, so
 * a rule that sits on a break is whole in one of them.
 */
export function chunkText(text: string, size = CHUNK_CHARS, overlap = CHUNK_OVERLAP): string[] {
  const t = text.replace(/\r\n?/g, '\n');
  if (t.length <= size) return t.trim() ? [t] : [];
  const parts: string[] = [];
  let start = 0;
  while (start < t.length) {
    let end = Math.min(t.length, start + size);
    if (end < t.length) {
      const floor = start + Math.floor(size * 0.7);
      const para = t.lastIndexOf('\n\n', end);
      const line = t.lastIndexOf('\n', end);
      end = para > floor ? para : line > floor ? line : end;
    }
    parts.push(t.slice(start, end));
    if (end >= t.length) break;
    // Back up to the start of a line inside the overlap.
    let next = Math.max(start + 1, end - overlap);
    const lineStart = t.indexOf('\n', next);
    if (lineStart >= 0 && lineStart < end) next = lineStart + 1;
    start = next;
  }
  return parts.filter((p) => p.trim());
}

// ---------------------------------------------------------------- tidying what was read

function tidyExact(raw: unknown): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const s = clean(item, 200).replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
    const key = s.toLowerCase();
    if (!s || seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= 60) break;
  }
  return out;
}

export function tidyRule(raw: Partial<Rule> | null | undefined, id: string): Rule | null {
  const text = clean(raw?.text, 900);
  if (!text) return null;
  const exact = tidyExact(raw?.exact);
  let need = oneOf(raw?.need, RULE_NEEDS, 'judge');
  // A rule with no words to look for cannot be checked by looking for words.
  if (!exact.length) need = 'judge';
  return {
    id,
    kind: oneOf(raw?.kind, RULE_KINDS, 'other'),
    text,
    applies: clean(raw?.applies, 200).replace(/^(all|every|any)( posts?| videos?)?\.?$/i, ''),
    need,
    where: oneOf(raw?.where, RULE_PLACES, 'anywhere'),
    exact: need === 'judge' ? [] : exact,
    ...(raw?.byManager ? { byManager: true } : {}),
  };
}

function tidyExample(raw: RawRead['examples'] extends Array<infer E> | undefined ? E : never): Example | null {
  const name = clean(raw?.name, 160);
  const text = clean(raw?.text, 2600);
  if (!name && !text) return null;
  return {
    name: name || text.split('\n')[0].slice(0, 80),
    kind: oneOf(raw?.kind, EXAMPLE_KINDS, 'idea'),
    type: oneOf(raw?.type, TYPES, 'Talking Head'),
    text,
    link: tidyLink(raw?.link),
  };
}

function uniqueLines(lists: Array<string[] | undefined>, max: number, each = 300): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    for (const item of Array.isArray(list) ? list : []) {
      const s = clean(item, each);
      const key = sameKey(s);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(s);
      if (out.length >= max) return out;
    }
  }
  return out;
}

/** The longest of the notes that says something the others do not; parts are joined in order. */
function joinNotes(notes: Array<string | undefined>, max: number): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const n of notes) {
    const s = clean(n, max);
    const key = sameKey(s);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out.join('\n').slice(0, max);
}

/** The counts the document sets, from whichever part named them. */
function mergeLimits(reads: RawRead[]): Limits {
  // Two parts naming two numbers is the document repeating or correcting itself; the later part wins.
  const pick = (key: keyof RawRead, max: number): number => {
    const values = reads.map((r) => whole(r[key], max)).filter((v) => v > 0);
    return values.length ? values[values.length - 1] : 0;
  };
  const l: Limits = {
    tagsMin: pick('tags_min', 30),
    tagsMax: pick('tags_max', 30),
    secondsMin: pick('seconds_min', 600),
    secondsMax: pick('seconds_max', 600),
    slidesMin: pick('slides_min', 20),
    slidesMax: pick('slides_max', 20),
  };
  if (l.tagsMax && l.tagsMin > l.tagsMax) l.tagsMin = 0;
  if (l.secondsMax && l.secondsMin > l.secondsMax) l.secondsMin = 0;
  if (l.slidesMax && l.slidesMin > l.slidesMax) l.slidesMin = 0;
  return l;
}

/**
 * The parts of a read, joined. Nothing a part found is dropped: a rule, a fact
 * or an example is left out only when another part already has it word for
 * word (the overlap between parts, or a document that repeats itself). Two
 * rules that say the same thing in different words are both kept.
 */
export function mergeReads(reads: RawRead[], read: Understanding['read'] = { parts: reads.length, chars: 0, cut: false }): Understanding {
  const rules: Rule[] = [];
  const ruleAt = new Map<string, number>();
  for (const r of reads) {
    for (const raw of Array.isArray(r.rules) ? r.rules : []) {
      const rule = tidyRule(raw as Partial<Rule>, `r${rules.length + 1}`);
      if (!rule) continue;
      const key = sameKey(rule.text);
      const at = ruleAt.get(key);
      if (at !== undefined) {
        // The same words read twice: keep one, with every exact string either reading found.
        const kept = rules[at];
        if (rule.need !== 'judge') {
          const exact = tidyExact([...kept.exact, ...rule.exact]);
          rules[at] = kept.need === 'judge' ? { ...rule, id: kept.id, exact } : { ...kept, exact };
        }
        continue;
      }
      if (rules.length >= MAX_RULES) continue;
      ruleAt.set(key, rules.length);
      rules.push(rule);
    }
  }

  const facts: ApprovedClaim[] = [];
  const factKeys = new Set<string>();
  for (const r of reads) {
    for (const f of Array.isArray(r.facts) ? r.facts : []) {
      const wording = clean(f?.wording, 400);
      const key = sameKey(wording);
      if (!key || factKeys.has(key) || facts.length >= MAX_FACTS) continue;
      factKeys.add(key);
      facts.push({ id: `doc:${facts.length + 1}`, wording, qualifier: clean(f?.qualifier, 240) || null });
    }
  }

  const examples: Example[] = [];
  const exampleAt = new Map<string, number>();
  for (const r of reads) {
    for (const raw of Array.isArray(r.examples) ? r.examples : []) {
      const ex = tidyExample(raw);
      if (!ex) continue;
      const key = sameKey(ex.name);
      const at = exampleAt.get(key);
      if (at !== undefined) {
        // An example cut by a part break: the fuller reading is the one to keep.
        if (ex.text.length > examples[at].text.length) examples[at] = { ...ex, link: ex.link || examples[at].link };
        continue;
      }
      if (examples.length >= MAX_EXAMPLES) continue;
      exampleAt.set(key, examples.length);
      examples.push(ex);
    }
  }

  const gaps: Gap[] = [];
  const gapKeys = new Set<string>();
  for (const r of reads) {
    for (const g of Array.isArray(r.gaps) ? r.gaps : []) {
      const question = clean(g?.question, 240);
      const key = sameKey(question);
      if (!key || gapKeys.has(key) || gaps.length >= 8) continue;
      gapKeys.add(key);
      gaps.push({ question, why: clean(g?.why, 240) });
    }
  }

  const asked = reads.map((r) => whole(r.asked, 500)).filter((n) => n > 0);
  return {
    productName: reads.map((r) => clean(r.product_name, 80)).find(Boolean) ?? '',
    product: joinNotes(reads.map((r) => r.product), 2400),
    audience: joinNotes(reads.map((r) => r.audience), 1200),
    tone: joinNotes(reads.map((r) => r.tone), 1200),
    asked: asked.length ? asked[asked.length - 1] : 0,
    // One part asking for more than the posts the brief holds is the brief asking.
    open: reads.some((r) => r.wants_more === true),
    rules,
    facts,
    examples,
    formats: uniqueLines(reads.map((r) => r.formats), MAX_LIST),
    angles: uniqueLines(reads.map((r) => r.angles), MAX_LIST),
    hooks: uniqueLines(reads.map((r) => r.hooks), MAX_LIST),
    limits: mergeLimits(reads),
    gaps,
    leftOut: uniqueLines(reads.map((r) => r.left_out), 12, 80),
    read,
  };
}

/** An Understanding that came back from a client or out of storage, made safe to use. */
export function tidyUnderstanding(raw: unknown): Understanding {
  const u = (raw && typeof raw === 'object' ? raw : {}) as Partial<Understanding>;
  const rules: Rule[] = [];
  for (const r of Array.isArray(u.rules) ? u.rules : []) {
    const rule = tidyRule(r, `r${rules.length + 1}`);
    if (rule && rules.length < MAX_RULES) rules.push(rule);
  }
  const facts: ApprovedClaim[] = [];
  for (const f of Array.isArray(u.facts) ? u.facts : []) {
    const wording = clean(f?.wording, 400);
    if (wording && facts.length < MAX_FACTS) facts.push({ id: `doc:${facts.length + 1}`, wording, qualifier: clean(f?.qualifier, 240) || null });
  }
  const examples = (Array.isArray(u.examples) ? u.examples : []).map((e) => tidyExample(e)).filter((e): e is Example => !!e).slice(0, MAX_EXAMPLES);
  const l = (u.limits ?? {}) as Partial<Limits>;
  return {
    productName: clean(u.productName, 80),
    product: clean(u.product, 2400),
    audience: clean(u.audience, 1200),
    tone: clean(u.tone, 1200),
    asked: whole(u.asked, 500),
    open: u.open === true,
    rules,
    facts,
    examples,
    formats: uniqueLines([u.formats], MAX_LIST),
    angles: uniqueLines([u.angles], MAX_LIST),
    hooks: uniqueLines([u.hooks], MAX_LIST),
    limits: { tagsMin: whole(l.tagsMin, 30), tagsMax: whole(l.tagsMax, 30), secondsMin: whole(l.secondsMin, 600), secondsMax: whole(l.secondsMax, 600), slidesMin: whole(l.slidesMin, 20), slidesMax: whole(l.slidesMax, 20) },
    gaps: (Array.isArray(u.gaps) ? u.gaps : [])
      .map((g) => ({ question: clean(g?.question, 240), why: clean(g?.why, 240), ...(clean(g?.answer, 600) ? { answer: clean(g?.answer, 600) } : {}) }))
      .filter((g) => g.question)
      .slice(0, 8),
    leftOut: uniqueLines([u.leftOut], 12, 80),
    read: { parts: whole(u.read?.parts, 200), chars: whole(u.read?.chars, 5_000_000), cut: !!u.read?.cut },
  };
}

// ---------------------------------------------------------------- how the rules read in a prompt

const KIND_LABEL: Record<RuleKind, string> = {
  say: 'must say',
  show: 'must show',
  never_say: 'never say',
  never_show: 'never show',
  tag: 'tags',
  disclosure: 'disclosure',
  cta: 'call to action',
  claim: 'claims',
  format: 'format',
  tone: 'tone',
  other: 'rule',
};

const PLACE_LABEL: Record<RulePlace, string> = {
  anywhere: 'anywhere in the post',
  spoken: 'in what is said',
  screen: 'in the on-screen text',
  caption: 'in the caption',
  caption_start: 'at the very start of the caption',
  caption_end: 'at the end of the caption',
};

export function ruleLine(r: Rule): string {
  const exact = r.need === 'judge' || !r.exact.length
    ? ''
    : r.need === 'none'
      ? ` Never, ${PLACE_LABEL[r.where]}: ${r.exact.map((e) => `"${e}"`).join(', ')}.`
      : r.need === 'one'
        ? ` At least one of these, exactly as written, ${PLACE_LABEL[r.where]}: ${r.exact.map((e) => `"${e}"`).join(', ')}.`
        : ` Exactly as written, ${PLACE_LABEL[r.where]}: ${r.exact.map((e) => `"${e}"`).join(', ')}.`;
  return `[${r.id}] (${KIND_LABEL[r.kind]}${r.applies ? `; applies to: ${r.applies}` : ''}) ${r.text}${exact}`;
}

export function limitLines(l: Limits): string[] {
  const span = (min: number, max: number, unit: string) => (min && max ? `${min} to ${max} ${unit}` : max ? `at most ${max} ${unit}` : min ? `at least ${min} ${unit}` : '');
  return [
    span(l.secondsMin, l.secondsMax, 'seconds for a video'),
    span(l.slidesMin, l.slidesMax, 'slides for a slideshow'),
    span(l.tagsMin, l.tagsMax, 'hashtags in all, the required ones included'),
  ].filter(Boolean);
}

// ---------------------------------------------------------------- the checks code can make

export type RuleBreak = {
  /** The rule's id, or 'limit' for a count the document sets. */
  rule: string;
  /** The rule in the document's words, for the manager and for the rewrite. */
  text: string;
  problem: string;
  /** How to put it right, for the rewrite. */
  fix: string;
};

export type PostText = { title?: string; clips: Pick<PlanClip, 'say' | 'onScreen'>[]; caption: string; tags: string[] };

const HASHTAG = /#[\p{L}\p{N}_]+/gu;

/** True when the phrase is in the text as its own words: "ad" is not found inside "bad", "#ad" is not found inside "#adventure". */
export function hasPhrase(text: string, phrase: string): boolean {
  const p = phrase.trim().toLowerCase();
  if (!p) return false;
  const t = text.toLowerCase();
  const edge = (ch: string | undefined) => !ch || !/[\p{L}\p{N}_]/u.test(ch);
  let from = 0;
  while (true) {
    const at = t.indexOf(p, from);
    if (at < 0) return false;
    const before = t[at - 1];
    const after = t[at + p.length];
    // A phrase that starts or ends on a mark ("$9.99", "Ad:") has its own edge there.
    const startOk = !/^[\p{L}\p{N}_]/u.test(p) || edge(before);
    const endOk = !/[\p{L}\p{N}_]$/u.test(p) || edge(after);
    if (startOk && endOk) return true;
    from = at + 1;
  }
}

/** The post's words by where they sit. The caption and its tags are one thing to a viewer. */
export function placesOf(post: PostText): Record<Exclude<RulePlace, 'caption_start' | 'caption_end'>, string> {
  const spoken = post.clips.map((c) => c.say ?? '').join('\n');
  const screen = post.clips.map((c) => c.onScreen ?? '').join('\n');
  const caption = `${post.caption ?? ''} ${(post.tags ?? []).join(' ')}`.trim();
  return { spoken, screen, caption, anywhere: [post.title ?? '', spoken, screen, caption].join('\n') };
}

/** Every hashtag the post carries, in the caption or the tags, once each. */
export function hashtagsOf(post: PostText): string[] {
  const all = [...(post.caption ?? '').match(HASHTAG) ?? [], ...(post.tags ?? []).map((t) => (t.startsWith('#') ? t : `#${t}`))];
  const seen = new Set<string>();
  return all.filter((t) => (seen.has(t.toLowerCase()) ? false : (seen.add(t.toLowerCase()), true)));
}

const wordsIn = (text: string): number => (text.trim() ? text.trim().split(/\s+/).length : 0);

/**
 * The rules that come down to words being there or not, held against a post.
 * Only rules that hold for every post are checked here; one that applies to
 * some posts needs the judgement of the model pass.
 */
export function checkRules(post: PostText, u: Pick<Understanding, 'rules' | 'limits'>, type: BriefType, wordsPerSecond = 2.6): RuleBreak[] {
  const breaks: RuleBreak[] = [];
  const places = placesOf(post);
  const caption = (post.caption ?? '').trim();
  const textAt = (where: RulePlace): string => (where === 'caption_start' || where === 'caption_end' ? places.caption : places[where]);
  const spokenType = type === 'Talking Head' || type === 'Greenscreen';
  // How the caption ends is about its own words: the hashtags that follow them do not count against it.
  const captionEnd = caption.replace(/(\s*#[\p{L}\p{N}_]+)+\s*$/u, '').trim();

  for (const r of u.rules) {
    if (r.need === 'judge' || r.applies || !r.exact.length) continue;
    // What nobody says in a post with no speech cannot be missing from it.
    if (r.where === 'spoken' && !spokenType && r.need !== 'none') continue;
    const text = textAt(r.where);
    const found = (e: string): boolean => {
      if (r.where === 'caption_start') return caption.toLowerCase().startsWith(e.trim().toLowerCase());
      if (r.where === 'caption_end') return hasPhrase(captionEnd.slice(-Math.max(80, e.length + 40)), e);
      return hasPhrase(text, e);
    };
    if (r.need === 'none') {
      // A banned word is banned wherever the rule points; "anywhere" covers the caption and tags too.
      const hit = r.exact.filter((e) => hasPhrase(r.where === 'caption_start' || r.where === 'caption_end' ? places.caption : text, e));
      if (hit.length) breaks.push({ rule: r.id, text: r.text, problem: `It uses ${hit.map((h) => `"${h}"`).join(', ')} ${PLACE_LABEL[r.where === 'caption_start' || r.where === 'caption_end' ? 'caption' : r.where]}.`, fix: `Take ${hit.length > 1 ? 'those words' : 'that'} out and say it another way.` });
    } else if (r.need === 'all') {
      const missing = r.exact.filter((e) => !found(e));
      if (missing.length) breaks.push({ rule: r.id, text: r.text, problem: `Missing ${PLACE_LABEL[r.where]}: ${missing.map((m) => `"${m}"`).join(', ')}.`, fix: `Add ${missing.map((m) => `"${m}"`).join(', ')} ${PLACE_LABEL[r.where]}, exactly as written.` });
    } else if (r.need === 'one') {
      if (!r.exact.some(found)) breaks.push({ rule: r.id, text: r.text, problem: `None of ${r.exact.map((m) => `"${m}"`).join(', ')} is ${PLACE_LABEL[r.where]}.`, fix: `Use one of them ${PLACE_LABEL[r.where]}, exactly as written.` });
    }
  }

  const l = u.limits;
  const tags = hashtagsOf(post).length;
  if (l.tagsMax && tags > l.tagsMax) breaks.push({ rule: 'limit', text: `At most ${l.tagsMax} hashtags.`, problem: `It has ${tags} hashtags.`, fix: `Keep the required hashtags and cut the others down to ${l.tagsMax} in all.` });
  if (l.tagsMin && tags < l.tagsMin) breaks.push({ rule: 'limit', text: `At least ${l.tagsMin} hashtags.`, problem: `It has ${tags} hashtags.`, fix: `Add hashtags that fit the post until there are ${l.tagsMin}.` });
  if (type === 'Slideshow') {
    const slides = post.clips.length;
    if (l.slidesMax && slides > l.slidesMax) breaks.push({ rule: 'limit', text: `At most ${l.slidesMax} slides.`, problem: `It has ${slides} slides.`, fix: `Cut it to ${l.slidesMax} slides.` });
    if (l.slidesMin && slides < l.slidesMin) breaks.push({ rule: 'limit', text: `At least ${l.slidesMin} slides.`, problem: `It has ${slides} slides.`, fix: `Bring it to ${l.slidesMin} slides.` });
  } else if (spokenType) {
    const seconds = Math.round(wordsIn(places.spoken) / wordsPerSecond);
    // Only a script that clearly cannot fit is a break; a few seconds over at a guessed speaking pace is not.
    if (l.secondsMax && seconds > l.secondsMax * 1.15) breaks.push({ rule: 'limit', text: `At most ${l.secondsMax} seconds.`, problem: `The script alone runs about ${seconds} seconds said out loud.`, fix: `Cut the spoken words to under ${Math.floor(l.secondsMax * wordsPerSecond)}.` });
  }
  return breaks;
}

// ---------------------------------------------------------------- the repairs with one right answer

const isTag = (s: string) => /^#[\p{L}\p{N}_]+$/u.test(s.trim());
const isHandle = (s: string) => /^@[\w.]+$/.test(s.trim());

/**
 * Puts right what has exactly one right answer: a required hashtag, handle or
 * caption opening that is missing is added, and hashtags over the document's
 * limit are cut, the required ones last. Anything that would need new words
 * (a line that must be said, a banned word in a sentence) is left for the
 * rewrite and reported by checkRules.
 */
export function enforceRules<T extends PostText>(post: T, u: Pick<Understanding, 'rules' | 'limits'>): T {
  let caption = (post.caption ?? '').trim();
  let tags = [...(post.tags ?? [])];
  const has = (tag: string) => hashtagsOf({ ...post, caption, tags }).some((t) => t.toLowerCase() === tag.toLowerCase());
  const required: string[] = [];
  const first: string[] = [];

  for (const r of u.rules) {
    if (r.need !== 'all' || r.applies || !r.exact.length) continue;
    if (r.where === 'caption_start') {
      const opening = r.exact[0].trim();
      if (opening && !caption.toLowerCase().startsWith(opening.toLowerCase())) caption = `${opening} ${caption}`.trim();
      if (isTag(opening)) required.push(opening);
      continue;
    }
    if (r.where !== 'caption' && r.where !== 'caption_end' && r.where !== 'anywhere') continue;
    for (const e of r.exact) {
      const s = e.trim();
      if (isTag(s)) {
        required.push(s);
        if (/\bfirst\b/i.test(r.text)) first.push(s);
        if (!has(s)) tags.push(s);
      } else if (isHandle(s) && (r.where === 'caption' || r.where === 'caption_end') && !hasPhrase(`${caption} ${tags.join(' ')}`, s)) {
        caption = `${caption} ${s}`.trim();
      }
    }
  }

  // Required tags lead, the ones the document wants first before the rest.
  const need = new Set(required.map((t) => t.toLowerCase()));
  const lead = new Set(first.map((t) => t.toLowerCase()));
  const seen = new Set<string>();
  tags = tags.filter((t) => (seen.has(t.toLowerCase()) ? false : (seen.add(t.toLowerCase()), true)));
  tags.sort((a, b) => Number(lead.has(b.toLowerCase())) - Number(lead.has(a.toLowerCase())) || Number(need.has(b.toLowerCase())) - Number(need.has(a.toLowerCase())));

  const max = u.limits.tagsMax;
  if (max) {
    const inCaption = new Set((caption.match(HASHTAG) ?? []).map((t) => t.toLowerCase()));
    // A tag already written into the caption is not counted twice.
    tags = tags.filter((t) => !inCaption.has(t.toLowerCase()));
    const room = Math.max(0, max - inCaption.size);
    if (tags.length > room) {
      const kept = tags.filter((t) => need.has(t.toLowerCase()));
      const extra = tags.filter((t) => !need.has(t.toLowerCase()));
      tags = [...kept, ...extra].slice(0, Math.max(room, kept.length));
    }
  }
  return { ...post, caption, tags };
}

/** The banned words that hold for every post, for the checks the brief engine already runs on each line. */
export function bannedEverywhere(u: Pick<Understanding, 'rules'>): string[] {
  return [...new Set(u.rules.filter((r) => r.need === 'none' && !r.applies && (r.where === 'anywhere' || r.where === 'spoken' || r.where === 'screen')).flatMap((r) => r.exact))];
}
