// Brief import with a fake model, and the document reader on real bytes. Run
// from supabase/functions: DENO_NO_PACKAGE_JSON=1 deno test --allow-env _shared/ai/
import { describe, it } from 'jsr:@std/testing@1/bdd';
import { expect } from 'jsr:@std/expect@1';
import { zipSync } from 'npm:fflate@0.8.2';

import type { AdminClient, GenerateArgs } from './briefEngine.ts';
import { arrayItemScanner, type ImportDeps, type ImportPost, type ImportRules, ImportUnreadableError, liftRules, listInput, listPosts, tidyPosts, writeImport } from './briefImport.ts';
import type { ReadDoc } from './docText.ts';
import type { BrainContext } from './contracts.ts';
import { DocReadError, docxToText, googleExport, htmlToText, notionPageId, notionToText, pdfLinks, readBytes, readFile, readLink } from './docText.ts';

const admin = {} as AdminClient;
const brain = (over: Partial<BrainContext> = {}): BrainContext => ({
  companyId: 'co-1', productName: 'Fernly', core: '', constraints: '', retrieved: '', approvedClaims: [], demoMoments: [], conflicts: [], coverage: 0, missing: [], bannedPhrases: ['green thumb'], ...over,
});
const base = (): ImportDeps => ({
  assembleBrainContext: async () => brain(),
  loadLegacyBrand: async () => null,
  recentBriefs: async () => [],
  queueQuestion: async () => undefined,
  now: () => Date.now(),
});
const utf8 = (s: string) => new TextEncoder().encode(s);

const rawPost = (title: string, over: Record<string, unknown> = {}) => ({ title, type: 'Talking Head', origin: 'document', angle: 'For new plant owners.', hook: 'I killed six ferns.', source: 'Script 1', direction: '', ...over });

describe('document reader', () => {
  it('reads a Word file, keeping headings and list items', () => {
    const xml = '<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Brief</w:t></w:r></w:p><w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>Never say &quot;guaranteed&quot;</w:t></w:r></w:p></w:body></w:document>';
    expect(docxToText(xml)).toBe('# Brief\n- Never say "guaranteed"');
    const doc = readBytes(zipSync({ 'word/document.xml': utf8(xml) }), 'brief.docx');
    expect(doc).toEqual({ kind: 'text', name: 'brief.docx', text: '# Brief\n- Never say "guaranteed"' });
  });

  it('reads slides and sheets in order', () => {
    const pptx = zipSync({ 'ppt/slides/slide2.xml': utf8('<a:p><a:r><a:t>Second</a:t></a:r></a:p>'), 'ppt/slides/slide1.xml': utf8('<a:p><a:r><a:t>First</a:t></a:r></a:p>') });
    expect((readBytes(pptx, 'deck.pptx') as { text: string }).text).toBe('## Slide 1\nFirst\n\n## Slide 2\nSecond');
    const xlsx = zipSync({
      'xl/workbook.xml': utf8('<workbook/>'),
      'xl/sharedStrings.xml': utf8('<sst><si><t>Hook</t></si><si><t>I killed six ferns</t></si></sst>'),
      'xl/worksheets/sheet1.xml': utf8('<sheetData><row r="1"><c t="s"><v>0</v></c><c t="s"><v>1</v></c><c><v>3</v></c></row></sheetData>'),
    });
    expect((readBytes(xlsx, 'plan.xlsx') as { text: string }).text).toBe('## Sheet 1\nHook | I killed six ferns | 3');
  });

  it('hands PDFs and pictures to the model as they are', () => {
    expect(readBytes(utf8('%PDF-1.7 rest'), 'a.pdf').kind).toBe('pdf');
    expect(readBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2]), 'page.png')).toMatchObject({ kind: 'image', mediaType: 'image/png' });
  });

  it('reads text, html and rtf, and names what it cannot open', () => {
    expect(readBytes(utf8('Hook: one\r\n\r\n\r\n\r\nClip: two'), 'a.txt')).toMatchObject({ text: 'Hook: one\n\nClip: two' });
    expect(htmlToText('<h1>Brief</h1><p>One &amp; two</p><script>x()</script>')).toBe('# Brief\nOne & two');
    expect((readBytes(utf8('{\\rtf1\\ansi Hello \\b world\\b0\\par Next}'), 'a.rtf') as { text: string }).text).toBe('Hello world\nNext');
    expect(() => readBytes(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0]), 'old.doc')).toThrow(DocReadError);
    expect(() => readBytes(new Uint8Array(0), 'empty.txt')).toThrow('empty');
    expect(() => readBytes(utf8('x'), 'photo.heic')).toThrow('JPG or PNG');
  });

  it('maps Google and Notion links to their export paths', () => {
    expect(googleExport(new URL('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUv/edit?usp=sharing'))?.href).toBe('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUv/export?format=docx');
    expect(googleExport(new URL('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUv/edit#gid=0'))?.href).toContain('format=xlsx');
    expect(googleExport(new URL('https://example.com/document/d/1AbCdEfGhIjKlMnOpQrStUv'))).toBeNull();
    expect(notionPageId(new URL('https://acme.notion.site/UGC-Brief-e040febf70a94950b8620e6f00005004?pvs=4'))).toBe('e040febf-70a9-4950-b862-0e6f00005004');
    expect(notionPageId(new URL('https://example.com/e040febf70a94950b8620e6f00005004'))).toBeNull();
  });

  it('walks a Notion page in order', () => {
    const blocks = {
      p: { value: { type: 'page', properties: { title: [['UGC brief']] }, content: ['a', 'b'] } },
      a: { value: { type: 'header', properties: { title: [['Hooks']] } } },
      b: { value: { type: 'bulleted_list', properties: { title: [['I killed '], ['six ferns', [['b']]]] }, content: ['c'] } },
      c: { value: { type: 'text', properties: { title: [['nested']] } } },
    };
    expect(notionToText(blocks, 'p')).toEqual({ title: 'UGC brief', text: '# Hooks\n- I killed six ferns\nnested' });
  });

  it('reads the newer Notion shape, keeps link addresses and fetches what a toggle hides', async () => {
    const wrap = (value: unknown) => ({ value: { value, role: 'reader' } });
    const page = 'e040febf-70a9-4950-b862-0e6f00005004';
    const first = { [page]: wrap({ type: 'page', properties: { title: [['Formats']] }, content: ['t'] }), t: wrap({ type: 'toggle', properties: { title: [['Gas prices, the format to copy']] }, content: ['h'] }) };
    const hidden = { h: wrap({ type: 'text', properties: { title: [['Follow '], ['this video', [['a', 'https://www.tiktok.com/@a/video/1']]]] } }) };
    const asked: string[] = [];
    const fetcher = (url: string | URL | Request, init?: RequestInit) => {
      asked.push(String(url).split('/').pop()!);
      if (String(url).endsWith('loadPageChunk')) return Promise.resolve(Response.json({ recordMap: { block: first }, cursor: { stack: [] } }));
      expect(JSON.parse(String(init?.body)).requests).toEqual([{ pointer: { table: 'block', id: 'h' }, version: -1 }]);
      return Promise.resolve(Response.json({ recordMap: { block: hidden } }));
    };
    const doc = await readLink('https://acme.notion.site/Formats-e040febf70a94950b8620e6f00005004', fetcher as never);
    expect(asked).toEqual(['loadPageChunk', 'syncRecordValuesMain']);
    expect(doc).toEqual({ kind: 'text', name: 'Formats', text: 'Gas prices, the format to copy\nFollow this video (https://www.tiktok.com/@a/video/1)' });
  });

  it('keeps a script table row by row and the address behind a link', () => {
    const rels = '<Relationships><Relationship Id="rId9" Type="hyperlink" Target="https://www.tiktok.com/@a/video/1" TargetMode="External"/></Relationships>';
    const cell = (t: string) => `<w:tc><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
    const xml = `<w:document><w:body><w:p><w:r><w:t>Reference: </w:t></w:r><w:hyperlink r:id="rId9"><w:r><w:t>watch this</w:t></w:r></w:hyperlink></w:p><w:tbl><w:tr>${cell('Scene')}${cell('Script')}</w:tr><w:tr>${cell('Hook')}${cell('I killed six ferns.')}</w:tr></w:tbl></w:body></w:document>`;
    const docs = readFile(zipSync({ 'word/document.xml': utf8(xml), 'word/_rels/document.xml.rels': utf8(rels), 'word/media/image1.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...new Array(9000).fill(1)]) }), 'brief.docx');
    expect(docs[0]).toMatchObject({ kind: 'text', text: 'Reference: watch this (https://www.tiktok.com/@a/video/1)\n\nScene | Script\nHook | I killed six ferns.' });
    // The pictures inside the file come along for the model to look at.
    expect(docs[1]).toMatchObject({ kind: 'image', name: 'Picture 1 in brief.docx', mediaType: 'image/png' });
  });

  it('keeps a calendar row lined up under its header, with sheet names, links and speaker notes', () => {
    const xlsx = zipSync({
      'xl/workbook.xml': utf8('<workbook><sheets><sheet name="March" sheetId="1" r:id="rId1"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': utf8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
      'xl/worksheets/_rels/sheet1.xml.rels': utf8('<Relationships><Relationship Id="rId1" Target="https://www.tiktok.com/@a/video/2" TargetMode="External"/></Relationships>'),
      'xl/worksheets/sheet1.xml': utf8('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Concept</t></is></c><c r="B1" t="inlineStr"><is><t>Hook</t></is></c><c r="C1" t="inlineStr"><is><t>Ref</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Six ferns</t></is></c><c r="C2" t="inlineStr"><is><t>ref</t></is></c></row></sheetData><hyperlinks><hyperlink ref="C2" r:id="rId1"/></hyperlinks></worksheet>'),
    });
    expect((readBytes(xlsx, 'plan.xlsx') as { text: string }).text).toBe('## March\nConcept | Hook | Ref\nSix ferns | | ref (https://www.tiktok.com/@a/video/2)');
    const pptx = zipSync({
      'ppt/slides/slide1.xml': utf8('<p:sld><a:p><a:r><a:rPr lang="en"/><a:t>Video 1: Storytime</a:t></a:r></a:p></p:sld>'),
      'ppt/slides/_rels/slide1.xml.rels': utf8('<Relationships><Relationship Id="rId2" Target="../notesSlides/notesSlide1.xml"/></Relationships>'),
      'ppt/notesSlides/notesSlide1.xml': utf8('<p:notes><a:p><a:r><a:t>Say it to camera.</a:t></a:r></a:p><a:p><a:r><a:t>1</a:t></a:r></a:p></p:notes>'),
    });
    expect((readBytes(pptx, 'deck.pptx') as { text: string }).text).toBe('## Slide 1\nVideo 1: Storytime\nNotes: Say it to camera.');
  });

  it('lists the addresses behind the links of a PDF', () => {
    const pdf = utf8('%PDF-1.7\n1 0 obj << /Type /Annot /A << /S /URI /URI (https://www.tiktok.com/@a/video/3) >> >> endobj\n2 0 obj << /A << /URI (https://www.tiktok.com/@a/video/3) >> >> endobj\n3 0 obj << /A << /URI (mailto:a@b.co) >> >> endobj');
    expect(pdfLinks(pdf)).toEqual(['https://www.tiktok.com/@a/video/3']);
    expect(readFile(pdf, 'a.pdf').map((d) => d.kind)).toEqual(['pdf', 'text']);
  });

  it('reads a Notion database as one entry per row with its columns named', () => {
    const blocks = {
      p: { value: { type: 'page', properties: { title: [['Plan']] }, content: ['db'] } },
      db: { value: { type: 'collection_view', collection_id: 'c1', view_ids: ['v1'] } },
      r1: { value: { type: 'page', properties: { title: [['Six ferns']], hk: [['I killed six ferns.']], dt: [['‣', [['d', { type: 'date', start_date: '2026-03-03' }]]]], who: [['‣', [['u', 'user-1']]]] }, content: ['n1'] } },
      n1: { value: { type: 'text', properties: { title: [['Film at the window.']] } } },
    };
    const tables = { db: { name: 'Ideas', schema: { title: { name: 'Name', type: 'title' }, hk: { name: 'Hook', type: 'text' }, dt: { name: 'Post date', type: 'date' }, who: { name: 'Owner', type: 'person' } }, rows: ['r1'] } };
    expect(notionToText(blocks, 'p', tables).text).toBe('## Ideas\n- Six ferns | Hook: I killed six ferns. | Post date: 2026-03-03\nFilm at the window.');
  });

  it('says a private Google file is private, and refuses local addresses', async () => {
    const signIn = async () => new Response('<html>Sign in</html>', { headers: { 'content-type': 'text/html' } });
    await expect(readLink('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUv/edit', signIn)).rejects.toThrow('Anyone with the link');
    await expect(readLink('http://localhost:3000/brief', signIn)).rejects.toThrow(DocReadError);
    const page = async () => new Response(`<html><title>Brief</title><body><p>${'Real brief text. '.repeat(30)}</p></body></html>`, { headers: { 'content-type': 'text/html' } });
    expect(await readLink('example.com/brief', page)).toMatchObject({ kind: 'text', name: 'Brief' });
  });
});

describe('listPosts', () => {
  const docs: ReadDoc[] = [{ kind: 'text', name: 'brief.txt', text: 'Hook one' }, { kind: 'pdf', name: 'b.pdf', base64: 'AAAA' }, { kind: 'image', name: 'p.png', base64: 'BBBB', mediaType: 'image/png' }];

  it('sends the files, lets the documents set the count, and shows each post once as it is found', async () => {
    let seen: Record<string, unknown> = {};
    const shown: [string, number][] = [];
    const raw = [rawPost('One'), rawPost('one'), rawPost('Two', { type: 'Nonsense' }), rawPost('Three', { origin: 'new' })];
    const posts = await listPosts(admin, { companyId: 'co-1', docs, onPost: (p, i) => shown.push([p.title, i]) }, {
      ...base(),
      generateWithFiles: (async (args: { onText?: (d: string, s: string) => void }) => {
        seen = args as Record<string, unknown>;
        // The answer arrives in pieces; the last post is only in the finished answer.
        const text = JSON.stringify({ readable: true, unreadable_reason: '', posts: raw.slice(0, 3) });
        for (let i = 7; i < text.length; i += 7) args.onText?.(text.slice(i - 7, i), text.slice(0, i));
        args.onText?.('', text);
        return { data: { readable: true, unreadable_reason: '', posts: raw } };
      }) as never,
    });
    expect((seen.documents as unknown[]).length).toBe(1);
    expect((seen.images as unknown[]).length).toBe(1);
    expect(String(seen.input)).toContain('<document name="brief.txt">\nHook one');
    expect(String(seen.input)).toContain('Attached PDF files: b.pdf.');
    expect(String(seen.input)).toContain('the documents decide it');
    expect(posts.map((p) => [p.title, p.type, p.origin])).toEqual([['One', 'Talking Head', 'document'], ['Two', 'Talking Head', 'document'], ['Three', 'Talking Head', 'new']]);
    expect(shown).toEqual([['One', 0], ['Two', 1], ['Three', 2]]);
  });

  it('turns an unreadable document into a reason for the manager', async () => {
    const run = listPosts(admin, { companyId: 'co-1', docs: [{ kind: 'text', name: 'a', text: 'x' }] }, {
      ...base(),
      generateWithFiles: (async () => ({ data: { readable: false, unreadable_reason: 'This is a parking receipt.', posts: [] } })) as never,
    });
    await expect(run).rejects.toThrow(ImportUnreadableError);
    await expect(run).rejects.toThrow('parking receipt');
  });

  it('caps the list and reads items out of a half written answer', () => {
    expect(tidyPosts(Array.from({ length: 40 }, (_, i) => rawPost(`Post ${i}`))).length).toBe(24);
    expect(tidyPosts(null)).toEqual([]);
    expect(listInput([{ kind: 'pdf', name: 'b.pdf', base64: 'A' }])).toContain('Attached PDF files: b.pdf.');
    const items: unknown[] = [];
    const scan = arrayItemScanner((x) => items.push(x));
    const text = '{"readable":true,"unreadable_reason":"a ] } [ { \\" trap","posts":[{"title":"A {1}","tags":["x"]},{"title":"B"},{"tit';
    scan('', text.slice(0, 20));
    scan('', text);
    expect(items).toEqual([{ title: 'A {1}', tags: ['x'] }, { title: 'B' }]);
  });
});

describe('liftRules', () => {
  it('numbers the claims, drops repeats, and comes back empty when the model fails', async () => {
    const rules = await liftRules({ companyId: 'co-1', docs: [{ kind: 'text', name: 'a', text: 'x' }] }, {
      generateWithFiles: (async () => ({
        data: {
          product: 'Fernly waters plants.', guidance: 'Never say guaranteed.',
          claims: [{ wording: 'Reminds you when to water.', qualifier: '' }, { wording: 'reminds you when to water.', qualifier: '' }, { wording: 'Free for three plants.', qualifier: 'on the free plan' }],
        },
      })) as never,
    });
    expect(rules.claims).toEqual([{ id: 'doc:1', wording: 'Reminds you when to water.', qualifier: null }, { id: 'doc:2', wording: 'Free for three plants.', qualifier: 'on the free plan' }]);
    const none = await liftRules({ companyId: 'co-1', docs: [] }, { generateWithFiles: (async () => { throw new Error('model down'); }) as never });
    expect(none).toEqual({ product: '', guidance: '', claims: [] });
  });
});

describe('writeImport', () => {
  const rules: ImportRules = {
    product: 'Fernly tells you when to water.', guidance: 'Never say guaranteed.',
    claims: [{ id: 'doc:1', wording: 'Reminds you when to water.', qualifier: null }],
  };
  const post: ImportPost = { title: 'I killed six ferns', type: 'Talking Head', origin: 'document', angle: 'For new plant owners.', hook: 'I killed six ferns.', source: 'Script 1: six ferns', direction: 'Film at the window.', link: '' };
  const docs: ReadDoc[] = [{ kind: 'text', name: 'brief.txt', text: 'Script 1: six ferns\nPoint: water by soil.' }, { kind: 'pdf', name: 'b.pdf', base64: 'AAAA' }];
  const script = (over: Record<string, unknown> = {}) => ({
    title: 'I killed six ferns', phrase: 'How to keep ferns alive', angle: 'For new plant owners who keep losing ferns.',
    clips: [
      { say: 'I killed six ferns before I worked this out.', onScreen: 'I killed six ferns', cta: false, shot: 'At the window.', demo_moment_id: null, claim_ids: [] },
      { say: 'I was watering on a schedule, not by the soil.', onScreen: 'Not by the soil', cta: false, shot: 'Finger in soil.', demo_moment_id: 'made-up', claim_ids: [] },
      { say: 'Now my phone reminds me when each one is dry.', onScreen: 'It reminds me', cta: false, shot: 'Phone in hand.', demo_moment_id: null, claim_ids: ['doc:1', 'c9'] },
      { say: 'Search Fernly if you keep buying the same plant.', onScreen: 'Search Fernly', cta: true, shot: 'To camera.', demo_moment_id: null, claim_ids: [] },
    ],
    hooks: [{ say: 'x', onScreen: 'y', visual: 'z', archetype: 'confession' }],
    caption: 'How to keep ferns alive.', tags: ['planttok', '#ferns'],
    ...over,
  });

  it('writes from the document, lets its claims stand and repairs what code can', async () => {
    const calls: (GenerateArgs & { documents?: unknown[]; filesAfter?: number })[] = [];
    const out = await writeImport(admin, { companyId: 'co-1', rules, post, docs }, {
      ...base(),
      generate: (async (args: GenerateArgs) => {
        calls.push(args);
        return { data: script() };
      }) as never,
    });
    // The empty brain did not stop it: the document is what is known.
    expect(calls[0].task).toBe('brief.import.write');
    expect(calls[0].context.length).toBe(3);
    expect(calls[0].context[1]).toContain('[doc:1] Reminds you when to water.');
    // The writer reads the documents itself, in the block every post of the import shares.
    expect(calls[0].context[1]).toContain('Point: water by soil.');
    expect(calls[0].context[1]).toContain('Never say guaranteed.');
    expect(calls[0].documents?.length).toBe(1);
    expect(calls[0].filesAfter).toBe(1);
    expect(calls[0].input).toContain('where it is called: Script 1: six ferns');
    // Unknown ids fail the code check, so one revision is asked for.
    expect(calls[1].task).toBe('brief.import.revise');
    expect(calls[1].input).toContain('made-up');
    expect(out.clips.length).toBe(4);
    expect(out.clips[2].claim_ids).toEqual(['doc:1']);
    expect(out.clips[1].demo_moment_id).toBeNull();
    expect(out.tags).toEqual(['#planttok', '#ferns']);
    expect(out.phrase).toBe('how to keep ferns alive');
    expect(out.hooks).toEqual([]);
    expect(out.clips[0].onScreen).toBe(out.title);
    expect(out.kill_reason).toBeNull();
  });

  it('keeps the outline line the draft wrote when a revision rewrites it', async () => {
    let n = 0;
    const out = await writeImport(admin, { companyId: 'co-1', rules, post, docs }, {
      ...base(),
      generate: (async () => {
        n += 1;
        return { data: script({ outline_note: n === 1 ? 'Video on how you stopped killing ferns. Questions for the Noni team: how is it disclosed?' : 'Only the hook was changed. Questions for the Noni team: none.' }) };
      }) as never,
    });
    expect(n).toBe(2);
    expect(out.outline_note).toBe('Video on how you stopped killing ferns.');
  });

  it('carries the example the document points to, and never an address that is not one', async () => {
    expect(tidyPosts([rawPost('One', { link: 'https://www.tiktok.com/@a/video/765?lang=en\n-GB' }), rawPost('Two', { link: 'see the inspo' }), rawPost('Three')]).map((p) => p.link)).toEqual(['https://www.tiktok.com/@a/video/765?lang=en-GB', '', '']);
    const calls: GenerateArgs[] = [];
    await writeImport(admin, { companyId: 'co-1', rules, post: { ...post, link: 'https://www.tiktok.com/@a/video/765' }, docs }, {
      ...base(),
      generate: (async (args: GenerateArgs) => {
        calls.push(args);
        return { data: script() };
      }) as never,
    });
    expect(calls[0].input).toContain('https://www.tiktok.com/@a/video/765. You have not seen this video.');
  });

  it('keeps the draft when the revision fails, and throws on an empty plan', async () => {
    let n = 0;
    const out = await writeImport(admin, { companyId: 'co-1', rules, post, docs }, {
      ...base(),
      generate: (async () => {
        n += 1;
        if (n === 2) throw new Error('model down');
        return { data: script() };
      }) as never,
    });
    expect(out.title).toBe('I killed six ferns');
    await expect(writeImport(admin, { companyId: 'co-1', rules, post, docs }, { ...base(), generate: (async () => ({ data: script({ clips: [] }) })) as never })).rejects.toThrow('empty plan');
  });
});
