// The part of holding a post to a brief that code does. Run from
// supabase/functions: DENO_NO_PACKAGE_JSON=1 deno test --allow-env _shared/ai/
import { describe, it } from 'jsr:@std/testing@1/bdd';
import { expect } from 'jsr:@std/expect@1';

import { bannedEverywhere, checkRules, chunkText, enforceRules, hashtagsOf, hasPhrase, mergeReads, type Rule, ruleLine, tidyUnderstanding } from './briefRules.ts';

const rule = (id: string, over: Partial<Rule>): Rule => ({ id, kind: 'other', text: 'A rule.', applies: '', need: 'judge', where: 'anywhere', exact: [], ...over });
const limits = { tagsMin: 0, tagsMax: 0, secondsMin: 0, secondsMax: 0, slidesMin: 0, slidesMax: 0 };
const post = (over: Record<string, unknown> = {}) => ({ title: 'Six dead ferns', clips: [{ say: 'I killed six ferns.', onScreen: 'Six dead ferns' }, { say: 'Plan first. Shop once.', onScreen: '' }], caption: 'He has not asked since.', tags: ['#ferns'], ...over });

describe('chunkText', () => {
  it('leaves a short text whole', () => {
    expect(chunkText('one\n\ntwo')).toEqual(['one\n\ntwo']);
    expect(chunkText('   ')).toEqual([]);
  });

  it('cuts a long text on blank lines, with every part of it inside some chunk', () => {
    const paras = Array.from({ length: 400 }, (_, i) => `Paragraph ${i}: ${'word '.repeat(30).trim()}.`);
    const text = paras.join('\n\n');
    const parts = chunkText(text, 5000, 400);
    expect(parts.length).toBeGreaterThan(5);
    for (const p of paras) expect(parts.some((part) => part.includes(p))).toBe(true);
    for (const part of parts) expect(part.length).toBeLessThanOrEqual(5000);
    // Parts overlap, so a rule that sits on a break is whole in one of them.
    expect(parts[1].trimStart().startsWith('Paragraph')).toBe(true);
  });

  it('still ends on a text with no breaks in it', () => {
    const parts = chunkText('x'.repeat(12000), 5000, 400);
    expect(parts.join('').length).toBeGreaterThanOrEqual(12000);
    expect(parts.length).toBeLessThan(6);
  });
});

describe('hasPhrase', () => {
  it('finds a phrase as its own words, whatever marks it starts or ends on', () => {
    expect(hasPhrase('this is bad', 'ad')).toBe(false);
    expect(hasPhrase('an ad for it', 'ad')).toBe(true);
    expect(hasPhrase('#adventure time', '#ad')).toBe(false);
    expect(hasPhrase('caption #ad', '#AD')).toBe(true);
    expect(hasPhrase('Ad: hello', 'Ad:')).toBe(true);
    expect(hasPhrase('only $9.99 now', '$9.99')).toBe(true);
    expect(hasPhrase('audience', 'die')).toBe(false);
    expect(hasPhrase('tag @forkful.app here', '@forkful.app')).toBe(true);
    expect(hasPhrase('anything', '  ')).toBe(false);
  });
});

describe('mergeReads', () => {
  it('keeps every rule a part found, and one copy of a rule two parts both read', () => {
    const u = mergeReads([
      { rules: [{ kind: 'tag', text: 'Use #forkfulpartner.', need: 'all', where: 'caption', exact: ['#forkfulpartner'] }, { kind: 'never_say', text: 'No health words.', need: 'none', exact: ['healthy'] }], tags_max: 5 },
      { rules: [{ kind: 'tag', text: 'use #forkfulpartner', need: 'all', where: 'caption', exact: ['#forkfulpartner', '#mealplanning'] }, { kind: 'never_say', text: 'Never say diet.', need: 'none', exact: ['diet'] }], tags_max: 4 },
    ]);
    expect(u.rules.map((r) => r.id)).toEqual(['r1', 'r2', 'r3']);
    expect(u.rules[0].exact).toEqual(['#forkfulpartner', '#mealplanning']);
    // Two rules that say different things are both kept.
    expect(bannedEverywhere(u)).toEqual(['healthy', 'diet']);
    // The later part's count is the document correcting itself.
    expect(u.limits.tagsMax).toBe(4);
  });

  it('keeps the fuller reading of an example cut by a part break', () => {
    const u = mergeReads([
      { examples: [{ name: 'Script 2', kind: 'script', type: 'Talking Head', text: 'I buy this every week.' }] },
      { examples: [{ name: 'script 2', kind: 'script', type: 'Talking Head', text: 'I buy this every week. I throw this out every week.', link: 'https://example.com/a' }] },
    ]);
    expect(u.examples.length).toBe(1);
    expect(u.examples[0].text).toContain('throw this out');
    expect(u.examples[0].link).toBe('https://example.com/a');
  });

  it('makes safe whatever comes back from a client', () => {
    const u = tidyUnderstanding({ rules: [{ text: 'Added by the manager.', byManager: true }, { text: '' }, null], limits: { tagsMax: 400 }, gaps: [{ question: 'What is it?', answer: 'A plant app.' }] });
    expect(u.rules).toEqual([{ id: 'r1', kind: 'other', text: 'Added by the manager.', applies: '', need: 'judge', where: 'anywhere', exact: [], byManager: true }]);
    expect(u.limits.tagsMax).toBe(30);
    expect(u.gaps[0].answer).toBe('A plant app.');
  });
});

describe('checkRules', () => {
  it('finds a banned word in the speech, the text, the caption and the tags', () => {
    const u = { rules: [rule('r1', { text: 'No health words.', need: 'none', exact: ['healthy', 'diet'] })], limits };
    expect(checkRules(post(), u, 'Talking Head')).toEqual([]);
    expect(checkRules(post({ tags: ['#healthy'] }), u, 'Talking Head')[0].problem).toContain('"healthy"');
    expect(checkRules(post({ caption: 'My diet plan.' }), u, 'Talking Head').length).toBe(1);
    expect(checkRules(post({ clips: [{ say: 'So healthy.', onScreen: '' }] }), u, 'Talking Head')[0].rule).toBe('r1');
  });

  it('holds required words to where the rule puts them', () => {
    const u = {
      rules: [
        rule('r1', { text: 'Caption begins with Ad:', need: 'all', where: 'caption_start', exact: ['Ad:'] }),
        rule('r2', { text: 'Tag the brand.', need: 'all', where: 'caption', exact: ['#forkfulpartner', '@forkful.app'] }),
        rule('r3', { text: 'Close on the line.', need: 'all', where: 'anywhere', exact: ['Plan first. Shop once.'] }),
        rule('r4', { text: 'One of these tags.', need: 'one', where: 'caption', exact: ['#dinnerideas', '#groceryhaul'] }),
        rule('r5', { text: 'Say Forkful.', need: 'all', where: 'spoken', exact: ['Forkful'] }),
      ],
      limits,
    };
    const breaks = checkRules(post(), u, 'Talking Head');
    expect(breaks.map((b) => b.rule)).toEqual(['r1', 'r2', 'r4', 'r5']);
    const fixed = post({ clips: [{ say: 'Forkful did it. Plan first. Shop once.', onScreen: '' }], caption: 'Ad: he has not asked since @forkful.app', tags: ['#forkfulpartner', '#groceryhaul'] });
    expect(checkRules(fixed, u, 'Talking Head')).toEqual([]);
    // Nothing is said in a slideshow, so a line that must be said out loud cannot be missing from it.
    expect(checkRules(fixed, u, 'Slideshow').map((b) => b.rule)).toEqual([]);
  });

  it('reads how a caption ends from its words, not from the hashtags after them', () => {
    const u = { rules: [rule('r1', { text: 'End captions with a light CTA.', need: 'one', where: 'caption_end', exact: ['Made w/ picsart', 'edited on @picsart'] })], limits };
    expect(checkRules(post({ caption: 'Blurry face edit tutorial, edited on @picsart #picsart #blurryface', tags: ['#photoedit'] }), u, 'Talking Head')).toEqual([]);
    expect(checkRules(post({ caption: 'Edited on @picsart. Blurry face edit tutorial for your next story post and more to come' }), u, 'Talking Head').length).toBe(1);
  });

  it('leaves a rule that binds only some posts, or needs judgement, to the model pass', () => {
    const u = { rules: [rule('r1', { need: 'none', exact: ['price'], applies: 'videos about the price' }), rule('r2', { need: 'judge' })], limits };
    expect(checkRules(post({ caption: 'the price' }), u, 'Talking Head')).toEqual([]);
  });

  it('holds the counts the brief sets, and lets a script a few seconds over go', () => {
    const u = { rules: [], limits: { ...limits, tagsMax: 2, tagsMin: 2, slidesMin: 5, slidesMax: 7, secondsMax: 10 } };
    expect(checkRules(post({ tags: ['#a', '#b', '#c'] }), u, 'Talking Head').map((b) => b.problem)).toEqual(['It has 3 hashtags.']);
    expect(checkRules(post({ tags: ['#a'], caption: 'x' }), u, 'Talking Head').map((b) => b.problem)).toEqual(['It has 1 hashtags.']);
    expect(checkRules(post({ tags: ['#a', '#b'] }), u, 'Slideshow').map((b) => b.problem)).toEqual(['It has 2 slides.']);
    // 28 words is about 11 seconds: over 10, inside the slack.
    const few = post({ tags: ['#a', '#b'], clips: [{ say: 'word '.repeat(28), onScreen: '' }] });
    expect(checkRules(few, u, 'Talking Head')).toEqual([]);
    const many = post({ tags: ['#a', '#b'], clips: [{ say: 'word '.repeat(60), onScreen: '' }] });
    expect(checkRules(many, u, 'Talking Head')[0].text).toBe('At most 10 seconds.');
  });
});

describe('enforceRules', () => {
  const u = {
    rules: [
      rule('r1', { kind: 'disclosure', text: 'Caption begins with Ad:', need: 'all', where: 'caption_start', exact: ['Ad:'] }),
      rule('r2', { kind: 'tag', text: '#forkfulpartner in every caption, always the first tag.', need: 'all', where: 'caption', exact: ['#forkfulpartner'] }),
      rule('r3', { kind: 'tag', text: 'Tag @forkful.app in the caption.', need: 'all', where: 'caption', exact: ['@forkful.app'] }),
      rule('r4', { kind: 'never_say', text: 'No health words.', need: 'none', exact: ['healthy'] }),
      rule('r5', { kind: 'cta', text: 'Close on the line.', need: 'all', where: 'anywhere', exact: ['Plan first. Shop once.'] }),
    ],
    limits: { ...limits, tagsMax: 3 },
  };

  it('adds the hashtag, handle and caption opening a rule demands, and cuts tags to the limit with the required ones kept', () => {
    const out = enforceRules(post({ tags: ['#a', '#b', '#c', '#d'] }), u);
    expect(out.caption).toBe('Ad: He has not asked since. @forkful.app');
    expect(out.tags).toEqual(['#forkfulpartner', '#a', '#b']);
    expect(checkRules(out, u, 'Talking Head')).toEqual([]);
  });

  it('does not write words into a sentence: a banned word or a missing line is left for the rewrite', () => {
    const out = enforceRules(post({ clips: [{ say: 'So healthy.', onScreen: '' }] }), u);
    expect(out.clips).toEqual([{ say: 'So healthy.', onScreen: '' }]);
    expect(checkRules(out, u, 'Talking Head').map((b) => b.rule)).toEqual(['r4', 'r5']);
  });

  it('counts a hashtag written into the caption once', () => {
    const out = enforceRules(post({ caption: 'Ad: dinner sorted #forkfulpartner @forkful.app', tags: ['#forkfulpartner', '#a', '#b', '#c'] }), u);
    expect(hashtagsOf(out).length).toBe(3);
    expect(out.tags).toEqual(['#a', '#b']);
  });
});

describe('ruleLine', () => {
  it('gives the rule in the brief\'s words with what code looks for', () => {
    expect(ruleLine(rule('r7', { kind: 'never_say', text: 'No health words.', need: 'none', exact: ['healthy', 'diet'], where: 'anywhere' }))).toBe('[r7] (never say) No health words. Never, anywhere in the post: "healthy", "diet".');
    expect(ruleLine(rule('r8', { kind: 'format', text: 'Five slides minimum.', applies: 'slideshows' }))).toBe('[r8] (format; applies to: slideshows) Five slides minimum.');
  });
});
