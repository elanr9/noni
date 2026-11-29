// Reads what a manager hands over as "a brief": an uploaded file (PDF, Word,
// PowerPoint, Excel, text, markdown, HTML, RTF, an image of a page) or a link
// (Google Docs, Sheets and Slides, Notion, Dropbox, any public page). The
// result is either plain text, or the bytes for the model to read itself
// (PDFs and images, where layout and pictures carry meaning).
//
// Nothing here calls a model. Every failure is a sentence the manager can act
// on ("set sharing to Anyone with the link"), thrown as DocReadError.

import { unzipSync, unzlibSync } from 'npm:fflate@0.8.2';

import { assertSafePublicHttpUrl } from '../crawlSite.ts';

export type ImageType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

export type ReadDoc =
  | { kind: 'text'; name: string; text: string }
  | { kind: 'pdf'; name: string; base64: string }
  | { kind: 'image'; name: string; base64: string; mediaType: ImageType };

/** A reason the manager can read and act on. */
export class DocReadError extends Error {}

export const MAX_FILE_BYTES = 24 * 1024 * 1024;
/** Claude reads a PDF up to 32 MB as base64 in the request; stay well inside it. */
export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 4_500_000;
export const MAX_DOC_CHARS = 120_000;

const USER_AGENT = 'Mozilla/5.0 (compatible; NoniBot/1.0)';
const FETCH_MS = 20_000;

// ---------------------------------------------------------------- bytes

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) binary += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(binary);
}

function startsWith(bytes: Uint8Array, magic: number[], at = 0): boolean {
  return magic.every((b, i) => bytes[at + i] === b);
}

function decode(bytes: Uint8Array): string {
  // UTF-16 with a byte order mark is what Windows Notepad and some exports write.
  if (startsWith(bytes, [0xff, 0xfe])) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (startsWith(bytes, [0xfe, 0xff])) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  return new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '');
}

function imageType(bytes: Uint8Array): ImageType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return null;
}

// ---------------------------------------------------------------- text shapes

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', hellip: '...', mdash: ', ', ndash: ', ' };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** Collapses runs of spaces and blank lines without losing the line structure a brief is written in. */
export function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\t  ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** HTML to text that keeps headings, paragraphs, list items and table rows on their own lines. */
export function htmlToText(html: string): string {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|head|template)[\s\S]*?<\/\1>/gi, ' ')
    // A link keeps its address beside its words: briefs point at example videos this way.
    .replace(/<a\b[^>]*\bhref="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, inner: string) => (inner.includes(href) || !inner.replace(/<[^>]+>/g, '').trim() ? inner : `${inner} (${href})`))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<h([1-6])[^>]*>/gi, (_, n: string) => `\n\n${'#'.repeat(Number(n))} `)
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article|header|footer|blockquote|ul|ol|table|pre)>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return tidy(decodeEntities(body));
}

/** RTF to text: drops the control words and groups that carry no reading text. */
export function rtfToText(rtf: string): string {
  const text = rtf
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|\*)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '')
    .replace(/\\par[d]?\b|\\line\b/g, '\n')
    .replace(/\\tab\b/g, ' ')
    .replace(/\\'([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\u(-?\d+)\??/g, (_, n: string) => String.fromCharCode(Number(n) < 0 ? Number(n) + 65536 : Number(n)))
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '')
    .replace(/\\([\\{}])/g, '$1');
  return tidy(text);
}

// ---------------------------------------------------------------- office files

type Zip = Record<string, Uint8Array>;

function xmlText(xml: string, runTag: string): string {
  const out: string[] = [];
  const re = new RegExp(`<${runTag}(?:\\s[^>]*)?>([\\s\\S]*?)</${runTag}>`, 'g');
  for (const m of xml.matchAll(re)) out.push(decodeEntities(m[1]));
  return out.join('');
}

const attr = (tag: string, name: string): string => decodeEntities(new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? '');

/** A part's relationships: id to target (a web address for a link, a path for a file). */
export function relsOf(xml: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of (xml ?? '').matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], 'Id');
    if (id) out[id] = attr(m[0], 'Target');
  }
  return out;
}

const isWeb = (v: string | undefined): v is string => !!v && /^https?:\/\//i.test(v);

/** One Word paragraph as text. A link keeps its address beside its words. */
function docxRun(p: string, rels: Record<string, string>): string {
  const xml = p
    .replace(/<w:tab\/>/g, '<w:t> </w:t>')
    .replace(/<w:br[^>]*\/>|<w:cr\/>/g, '<w:t>\n</w:t>')
    .replace(/<w:hyperlink\b([^>]*)>([\s\S]*?)<\/w:hyperlink>/g, (_, attrs: string, inner: string) => {
      const href = rels[attr(` ${attrs}`, 'r:id')];
      return isWeb(href) && !xmlText(inner, 'w:t').includes(href) ? `${inner}<w:t> (${href.replace(/&/g, '&amp;')})</w:t>` : inner;
    });
  return xmlText(xml, 'w:t');
}

/** A Word document in order: headings marked, list items dashed, a table as one line per row. */
export function docxToText(xml: string, rels: Record<string, string> = {}): string {
  const lines: string[] = [];
  for (const m of xml.matchAll(/<w:tbl[ >][\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g)) {
    const p = m[0];
    if (p.startsWith('<w:tbl')) {
      // A script table (scene, visual, voiceover) or a calendar: the cells of a row stay together.
      lines.push('');
      for (const row of p.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)) {
        const cells = [...row[0].matchAll(/<w:tc[ >][\s\S]*?<\/w:tc>/g)].map((c) =>
          [...c[0].matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((x) => docxRun(x[0], rels).replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean).join(' / '));
        if (cells.some(Boolean)) lines.push(cells.join(' | '));
      }
      lines.push('');
      continue;
    }
    const text = docxRun(p, rels);
    if (!text.trim()) {
      lines.push('');
      continue;
    }
    const heading = /<w:pStyle w:val="(?:Heading|Title|heading)\s?(\d)?/i.exec(p);
    const listed = /<w:numPr[ >/]/.test(p);
    lines.push(heading ? `\n${'#'.repeat(Math.min(3, Number(heading[1] ?? 1)))} ${text.trim()}` : listed ? `- ${text.trim()}` : text.trim());
  }
  return tidy(lines.join('\n'));
}

function numbered(zip: Zip, pattern: RegExp): string[] {
  return Object.keys(zip)
    .map((name) => ({ name, n: Number(pattern.exec(name)?.[1] ?? NaN) }))
    .filter((f) => Number.isFinite(f.n))
    .sort((a, b) => a.n - b.n)
    .map((f) => f.name);
}

/** The text of one slide or notes page: a paragraph a line, a table a line per row, links with their address. */
function slideLines(xml: string, rels: Record<string, string>): string[] {
  const para = (p: string): string => {
    const text = xmlText(p, 'a:t').trim();
    const links = [...new Set([...p.matchAll(/<a:hlinkClick\b[^>]*>/g)].map((h) => rels[attr(h[0], 'r:id')]).filter(isWeb))].filter((l) => !text.includes(l));
    return text ? `${text}${links.length ? ` (${links.join(', ')})` : ''}` : '';
  };
  const lines: string[] = [];
  for (const m of xml.matchAll(/<a:tr[ >][\s\S]*?<\/a:tr>|<a:p(?:\s[^>]*)?>[\s\S]*?<\/a:p>/g)) {
    if (m[0].startsWith('<a:tr')) {
      const cells = [...m[0].matchAll(/<a:tc[ >][\s\S]*?<\/a:tc>/g)].map((c) => [...c[0].matchAll(/<a:p(?:\s[^>]*)?>[\s\S]*?<\/a:p>/g)].map((x) => para(x[0])).filter(Boolean).join(' / '));
      if (cells.some(Boolean)) lines.push(cells.join(' | '));
    } else {
      const line = para(m[0]);
      if (line) lines.push(line);
    }
  }
  return lines;
}

const columnOf = (ref: string): number => {
  let n = 0;
  for (const ch of (/^[A-Z]+/i.exec(ref)?.[0] ?? '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

function officeText(zip: Zip): string | null {
  const utf8 = (name: string) => (zip[name] ? new TextDecoder('utf-8').decode(zip[name]) : '');
  if (zip['word/document.xml']) return docxToText(utf8('word/document.xml'), relsOf(utf8('word/_rels/document.xml.rels')));
  const slides = numbered(zip, /^ppt\/slides\/slide(\d+)\.xml$/);
  if (slides.length) {
    return tidy(
      slides
        .map((name, i) => {
          const rels = relsOf(utf8(name.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels'));
          const lines = slideLines(utf8(name), rels);
          // What the presenter wrote under the slide is often the actual script.
          const notesAt = Object.values(rels).find((t) => /notesSlide\d+\.xml$/.test(t));
          const notes = notesAt ? slideLines(utf8(`ppt/notesSlides/${notesAt.split('/').pop()}`), {}).filter((l) => !/^\d+$/.test(l)) : [];
          return `## Slide ${i + 1}\n${lines.join('\n')}${notes.length ? `\nNotes: ${notes.join(' ')}` : ''}`;
        })
        .join('\n\n'),
    );
  }
  if (zip['xl/workbook.xml']) {
    const shared = zip['xl/sharedStrings.xml']
      ? [...utf8('xl/sharedStrings.xml').matchAll(/<si>[\s\S]*?<\/si>/g)].map((m) => xmlText(m[0], 't'))
      : [];
    const bookRels = relsOf(utf8('xl/_rels/workbook.xml.rels'));
    const named = new Map<string, string>();
    for (const m of utf8('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)) {
      const target = bookRels[attr(m[0], 'r:id')];
      if (target) named.set(`xl/${target.replace(/^\/?(xl\/)?/, '')}`, attr(m[0], 'name'));
    }
    const sheets = numbered(zip, /^xl\/worksheets\/sheet(\d+)\.xml$/);
    return tidy(
      sheets
        .map((name, i) => {
          const xml = utf8(name);
          const rels = relsOf(utf8(name.replace('xl/worksheets/', 'xl/worksheets/_rels/') + '.rels'));
          const links = new Map<string, string>();
          for (const h of xml.matchAll(/<hyperlink\b[^>]*>/g)) {
            const href = rels[attr(h[0], 'r:id')];
            if (isWeb(href)) links.set(attr(h[0], 'ref').split(':')[0], href);
          }
          // A cell stays in its column, so a row still lines up under the header when a cell is empty.
          const rows = [...xml.matchAll(/<row[ >][\s\S]*?<\/row>/g)].map((row) => {
            const cells: string[] = [];
            for (const cell of row[0].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
              const ref = attr(` ${cell[1]}`, 'r');
              const inner = cell[2] ?? '';
              const raw = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? xmlText(inner, 't');
              let value = (/\st="s"/.test(` ${cell[1]}`) ? shared[Number(raw)] ?? '' : decodeEntities(raw)).replace(/\s*\n\s*/g, ' / ').trim();
              const href = links.get(ref);
              if (href && !value.includes(href)) value = value ? `${value} (${href})` : href;
              const at = ref ? columnOf(ref) : cells.length;
              while (cells.length < at) cells.push('');
              cells[at] = value;
            }
            while (cells.length && !cells[cells.length - 1]) cells.pop();
            return cells.some(Boolean) ? cells.join(' | ') : '';
          });
          return `## ${named.get(name) || `Sheet ${i + 1}`}\n${rows.filter(Boolean).join('\n')}`;
        })
        .join('\n\n'),
    );
  }
  return null;
}

const MAX_EMBEDDED_IMAGES = 8;
const MIN_EMBEDDED_BYTES = 8_000;
const ZIP_TEXT = /^(word\/document\.xml|word\/_rels\/document\.xml\.rels|ppt\/slides\/slide\d+\.xml|ppt\/slides\/_rels\/slide\d+\.xml\.rels|ppt\/notesSlides\/notesSlide\d+\.xml|xl\/(workbook|sharedStrings)\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/worksheets\/sheet\d+\.xml|xl\/worksheets\/_rels\/sheet\d+\.xml\.rels)$/;
const ZIP_MEDIA = /^(word|ppt)\/media\/[^/]+\.(png|jpe?g|gif|webp)$/i;

/** The pictures inside a Word or PowerPoint file (reference screenshots, example posts), in order, for the model to look at. */
function embeddedImages(zip: Zip, label: string): ReadDoc[] {
  const names = Object.keys(zip).filter((n) => ZIP_MEDIA.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const out: ReadDoc[] = [];
  for (const name of names) {
    const mediaType = imageType(zip[name]);
    if (!mediaType) continue;
    out.push({ kind: 'image', name: `Picture ${out.length + 1} in ${label}`, base64: toBase64(zip[name]), mediaType });
    if (out.length >= MAX_EMBEDDED_IMAGES) break;
  }
  return out;
}

// ---------------------------------------------------------------- pdf links

/**
 * The web addresses a PDF's links point to, in file order. A PDF exported
 * from Notion or Google Docs shows "Jordyn's post" and keeps the address in
 * a link the page text does not carry.
 */
export function pdfLinks(bytes: Uint8Array): string[] {
  if (bytes.length > 12 * 1024 * 1024) return [];
  const latin = new TextDecoder('latin1');
  const raw = latin.decode(bytes);
  const found: string[] = [];
  const scan = (text: string) => {
    for (const m of text.matchAll(/\/URI\s*\(((?:\\.|[^\\)])*)\)/g)) {
      const url = m[1].replace(/\\([()\\])/g, '$1').trim();
      if (/^https?:\/\//i.test(url) && !found.includes(url)) found.push(url);
      if (found.length >= 80) return;
    }
  };
  scan(raw);
  // Newer PDFs pack their objects into compressed streams.
  let opened = 0;
  for (const m of raw.matchAll(/\/Type\s*\/ObjStm[\s\S]{0,300}?stream\r?\n/g)) {
    if (opened >= 60 || found.length >= 80) break;
    const start = m.index + m[0].length;
    const end = raw.indexOf('endstream', start);
    if (end < 0 || end - start > 4_000_000) continue;
    opened += 1;
    try {
      scan(latin.decode(unzlibSync(bytes.subarray(start, end))));
    } catch {
      // Not a deflate stream, or cut short: the links it held are not listed.
    }
  }
  return found;
}

// ---------------------------------------------------------------- one upload

const extensionOf = (name: string) => (/\.([a-z0-9]{1,6})$/i.exec(name.trim())?.[1] ?? '').toLowerCase();

/**
 * Turns one uploaded or downloaded file into what the planner reads: the
 * file itself first, then anything inside it that its text does not carry
 * (the pictures in a Word file or a deck, the addresses behind a PDF's links).
 */
export function readFile(bytes: Uint8Array, name: string, mime = ''): ReadDoc[] {
  const label = name.trim() || 'Document';
  const ext = extensionOf(label);
  if (!bytes.length) throw new DocReadError(`${label} is empty.`);
  if (bytes.length > MAX_FILE_BYTES) throw new DocReadError(`${label} is larger than 24 MB. Export a smaller copy and try again.`);

  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) {
    if (bytes.length > MAX_PDF_BYTES) throw new DocReadError(`${label} is larger than 20 MB. Export it without full-size images, or split it in two.`);
    const links = pdfLinks(bytes);
    return [
      { kind: 'pdf', name: label, base64: toBase64(bytes) },
      ...(links.length ? [{ kind: 'text' as const, name: `Links in ${label}`, text: `The links in ${label} point to these addresses, in the order they appear:\n${links.map((l) => `- ${l}`).join('\n')}` }] : []),
    ];
  }
  const image = imageType(bytes);
  if (image) {
    if (bytes.length > MAX_IMAGE_BYTES) throw new DocReadError(`${label} is too large to read as a picture. Save it smaller or export the brief as a PDF.`);
    return [{ kind: 'image', name: label, base64: toBase64(bytes), mediaType: image }];
  }
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    let zip: Zip;
    try {
      zip = unzipSync(bytes, { filter: (file) => ZIP_TEXT.test(file.name) || (ZIP_MEDIA.test(file.name) && file.originalSize >= MIN_EMBEDDED_BYTES && file.originalSize <= MAX_IMAGE_BYTES) });
    } catch {
      throw new DocReadError(`${label} could not be opened. Export it as a PDF and try again.`);
    }
    const text = officeText(zip);
    if (text === null) throw new DocReadError(`${label} is not a kind of file Noni can read. Export it as a PDF and try again.`);
    const images = embeddedImages(zip, label);
    // A deck that is all pictures still has something to read.
    if (!text.replace(/^## .*$/gm, '').trim() && !images.length) throw new DocReadError(`${label} has no text in it. Export it as a PDF and try again.`);
    return [{ kind: 'text', name: label, text: text.slice(0, MAX_DOC_CHARS) || '(This file is pictures only. They follow.)' }, ...images];
  }
  // Legacy Word (.doc), Pages and Keynote are binary formats with no reader here.
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0]) || ['doc', 'pages', 'key', 'numbers', 'ppt', 'xls'].includes(ext)) {
    throw new DocReadError(`${label} is in an older format Noni cannot open. Export it as a PDF or a .docx and try again.`);
  }
  if (['heic', 'heif', 'tiff', 'tif', 'bmp'].includes(ext) || /image\/(heic|heif|tiff|bmp)/i.test(mime)) {
    throw new DocReadError(`${label} is a picture format Noni cannot read. Save it as a JPG or PNG, or export the brief as a PDF.`);
  }

  const raw = decode(bytes);
  // A file that decodes to control characters is binary, whatever it is called.
  // deno-lint-ignore no-control-regex
  const control = (raw.slice(0, 4000).match(/[\u0000-\u0008\u000e-\u001f]/g) ?? []).length;
  if (control > 40) throw new DocReadError(`${label} is not a kind of file Noni can read. Export it as a PDF and try again.`);
  const text = ext === 'rtf' || raw.startsWith('{\\rtf')
    ? rtfToText(raw)
    : ext === 'html' || ext === 'htm' || /text\/html/i.test(mime) || /^\s*<(!doctype|html)/i.test(raw)
      ? htmlToText(raw)
      : tidy(raw);
  if (!text.trim()) throw new DocReadError(`${label} has no text in it.`);
  return [{ kind: 'text', name: label, text: text.slice(0, MAX_DOC_CHARS) }];
}

/** The file itself, without what is inside it. */
export function readBytes(bytes: Uint8Array, name: string, mime = ''): ReadDoc {
  return readFile(bytes, name, mime)[0];
}

// ---------------------------------------------------------------- links

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

async function get(fetcher: Fetcher, url: string, init: RequestInit = {}): Promise<Response> {
  assertSafePublicHttpUrl(url);
  const res = await fetcher(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_MS),
    ...init,
    headers: { 'User-Agent': USER_AGENT, ...(init.headers ?? {}) },
  });
  // A redirect may have left the public internet.
  if (res.url) assertSafePublicHttpUrl(res.url);
  return res;
}

async function bodyBytes(res: Response, label: string): Promise<Uint8Array> {
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > MAX_FILE_BYTES) throw new DocReadError(`${label} is larger than 24 MB.`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_FILE_BYTES) throw new DocReadError(`${label} is larger than 24 MB.`);
  return bytes;
}

const PRIVATE_GOOGLE = 'That Google file is private. In Google, tap Share, set General access to "Anyone with the link", then try again. Or export it as a PDF and upload that.';
const PRIVATE_NOTION = 'That Notion page is private. In Notion, tap Share, turn on "Share to web", then try again. Or export it as a PDF and upload that.';

/** The export address of a Google Docs, Sheets, Slides or Drive link, or null when it is not one. */
export function googleExport(url: URL): { href: string; name: string } | null {
  if (!/(^|\.)google\.com$/i.test(url.hostname)) return null;
  const id = /\/d\/([A-Za-z0-9_-]{15,})/.exec(url.pathname)?.[1] ?? url.searchParams.get('id');
  if (!id) return null;
  if (url.pathname.includes('/document/')) return { href: `https://docs.google.com/document/d/${id}/export?format=docx`, name: 'Google Doc.docx' };
  if (url.pathname.includes('/spreadsheets/')) return { href: `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`, name: 'Google Sheet.xlsx' };
  // A deck is laid out to be looked at, so it is read as pages rather than as loose text.
  if (url.pathname.includes('/presentation/')) return { href: `https://docs.google.com/presentation/d/${id}/export/pdf`, name: 'Google Slides.pdf' };
  if (url.hostname.startsWith('drive.')) return { href: `https://drive.google.com/uc?export=download&id=${id}`, name: 'Google Drive file' };
  return null;
}

/** The dashed page id in a Notion link, or null. */
export function notionPageId(url: URL): string | null {
  if (!/(^|\.)notion\.(so|site)$/i.test(url.hostname)) return null;
  const tail = url.pathname.split('/').filter(Boolean).pop() ?? '';
  const hex = (/([0-9a-f]{32})$/i.exec(tail.replace(/-/g, ''))?.[1] ?? url.searchParams.get('p') ?? '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

type NotionValue = {
  id?: string;
  type?: string;
  properties?: Record<string, unknown>;
  content?: string[];
  format?: Record<string, unknown>;
  parent_id?: string;
  space_id?: string;
  collection_id?: string;
  view_ids?: string[];
};
/** A record as Notion sends it. Newer answers wrap the block one level deeper, beside the reader's role. */
type NotionBlock = { value?: NotionValue & { value?: NotionValue }; spaceId?: string };
type NotionSchema = Record<string, { name?: string; type?: string }>;
/** What a database on the page holds: its name, its columns and its rows in view order. */
export type NotionTable = { name: string; schema: NotionSchema; rows: string[] };

function notionValue(block: NotionBlock | undefined): NotionValue | undefined {
  const v = block?.value;
  return v?.value && typeof v.value === 'object' ? v.value : v;
}

/** Rich text as plain text. A link keeps its address, a date reads as a date, and a mention of another page reads as that page's title. */
function notionPlain(rich: unknown, blocks: Record<string, NotionBlock> = {}): string {
  if (!Array.isArray(rich)) return '';
  return rich.map((part) => {
    if (!Array.isArray(part) || typeof part[0] !== 'string') return '';
    const text = part[0];
    const marks: unknown[][] = Array.isArray(part[1]) ? part[1].filter(Array.isArray) : [];
    const link = marks.find((m) => m[0] === 'a' && typeof m[1] === 'string')?.[1] as string | undefined;
    if (text === '‣') {
      const page = marks.find((m) => m[0] === 'p' && typeof m[1] === 'string')?.[1] as string | undefined;
      if (page) return notionPlain(notionValue(blocks[page])?.properties?.title);
      const date = marks.find((m) => m[0] === 'd' && m[1] && typeof m[1] === 'object')?.[1] as { start_date?: string; end_date?: string } | undefined;
      return date?.start_date ? `${date.start_date}${date.end_date ? ` to ${date.end_date}` : ''}` : '';
    }
    if (!link || !text.trim()) return text;
    const href = link.startsWith('/') ? `https://www.notion.so${link}` : link;
    return text.trim() === href ? href : `${text.trimEnd()} (${href})${/\s$/.test(text) ? ' ' : ''}`;
  }).join('');
}

const isTable = (type: string | undefined) => type === 'collection_view' || type === 'collection_view_page';
const tableIdOf = (block: NotionValue | undefined): string =>
  block?.collection_id ?? ((block?.format?.collection_pointer as { id?: string } | undefined)?.id ?? '');

/** A Notion record map as indented text, in page order. A database reads as one entry per row, with its columns named. */
export function notionToText(blocks: Record<string, NotionBlock>, pageId: string, tables: Record<string, NotionTable> = {}): { title: string; text: string } {
  const lines: string[] = [];
  const seen = new Set<string>();
  const walk = (id: string, depth: number, row?: NotionSchema) => {
    if (seen.has(id)) return;
    seen.add(id);
    const block = notionValue(blocks[id]);
    if (!block) return;
    const type = block.type ?? '';
    const pad = '  '.repeat(Math.max(0, depth - 1));
    const props = block.properties ?? {};
    let text = notionPlain(props.title, blocks).trim();
    if (row) {
      // A row of a database: its name, then every column that holds something.
      const cells = Object.entries(row)
        .filter(([key, col]) => key !== 'title' && !['person', 'created_by', 'last_edited_by', 'created_time', 'last_edited_time', 'relation', 'rollup', 'formula'].includes(col.type ?? ''))
        .map(([key, col]) => {
          const raw = notionPlain(props[key], blocks).trim();
          const value = col.type === 'checkbox' ? (raw === 'Yes' ? 'yes' : '') : raw;
          return value ? `${col.name ?? key}: ${value.replace(/\n+/g, ' / ')}` : '';
        })
        .filter(Boolean);
      lines.push(`${pad}- ${text || 'Untitled'}${cells.length ? ` | ${cells.join(' | ')}` : ''}`);
      for (const child of block.content ?? []) walk(child, depth + 2);
      return;
    }
    if (type === 'table_row') {
      // A row keeps its cells in the table's column order.
      const order = (notionValue(blocks[block.parent_id ?? ''])?.format?.table_block_column_order as string[] | undefined) ?? Object.keys(props);
      text = order.map((col) => notionPlain(props[col], blocks).trim()).join(' | ');
    }
    // A video, an embed, a bookmark or a file is its address, with any caption beside it.
    const source = notionPlain(props.source ?? props.link).trim();
    if (source && /^https?:\/\//i.test(source) && !text.includes(source) && type !== 'image') {
      text = [text, notionPlain(props.caption, blocks).trim(), source].filter(Boolean).join(' ');
    } else if (type === 'image') {
      const caption = notionPlain(props.caption, blocks).trim();
      text = `[picture${caption ? `: ${caption}` : ''}]`;
    }
    const table = isTable(type) ? tables[id] : undefined;
    if (table) text = table.name || text || 'Table';
    if (id !== pageId && text) {
      const prefix = type === 'header' ? '\n# ' : type === 'sub_header' ? '\n## ' : type === 'sub_sub_header' ? '\n### ' : type === 'page' || table ? '\n## '
        : type === 'bulleted_list' || type === 'numbered_list' || type === 'to_do' ? '- ' : type === 'quote' ? '> ' : '';
      lines.push(`${pad}${prefix}${text.replace(/\n+/g, `\n${pad}`)}`);
    }
    for (const child of table?.rows ?? []) walk(child, depth + 1, table!.schema);
    for (const child of block.content ?? []) walk(child, depth + 1);
  };
  walk(pageId, 0);
  const root = notionValue(blocks[pageId]);
  return { title: notionPlain(root?.properties?.title).trim() || tables[pageId]?.name || '', text: tidy(lines.join('\n')) };
}

const NOTION_MAX_BLOCKS = 4000;
const NOTION_MAX_TABLES = 6;
const NOTION_MAX_IMAGES = 6;

/** Everything under the page that is loaded, and the ids it points to that are not: what sits inside a toggle, a column, a row or a page within the page. */
function notionReach(blocks: Record<string, NotionBlock>, pageId: string, tables: Record<string, NotionTable>, asked: Set<string>): { reached: string[]; missing: string[] } {
  const missing = new Set<string>();
  const seen = new Set<string>();
  const stack = [pageId];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const child of [...(notionValue(blocks[id])?.content ?? []), ...(tables[id]?.rows ?? [])]) {
      if (blocks[child]) stack.push(child);
      else if (!asked.has(child)) missing.add(child);
    }
  }
  return { reached: [...seen], missing: [...missing] };
}

/** Reads a public Notion page: its text, the rows of its databases, what its toggles hide, and its pictures. */
async function readNotion(fetcher: Fetcher, pageId: string): Promise<ReadDoc[]> {
  const blocks: Record<string, NotionBlock> = {};
  const collections: Record<string, { value?: { name?: unknown; schema?: NotionSchema; value?: { name?: unknown; schema?: NotionSchema } } }> = {};
  const tables: Record<string, NotionTable> = {};
  type RecordMap = { block?: Record<string, NotionBlock>; collection?: typeof collections };
  const take = (map: RecordMap | undefined) => {
    Object.assign(blocks, map?.block ?? {});
    Object.assign(collections, map?.collection ?? {});
  };
  const call = (path: string, body: unknown) =>
    get(fetcher, `https://www.notion.so/api/v3/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let cursor: unknown = { stack: [] };
  for (let chunk = 0; chunk < 8; chunk += 1) {
    const res = await call('loadPageChunk', { pageId, limit: 100, cursor, chunkNumber: chunk, verticalColumns: false });
    if (!res.ok) throw new DocReadError(PRIVATE_NOTION);
    const json = (await res.json().catch(() => null)) as { recordMap?: RecordMap; cursor?: { stack?: unknown[] } } | null;
    take(json?.recordMap);
    cursor = json?.cursor;
    if (!json?.cursor?.stack?.length) break;
  }
  // The first load leaves out whatever is folded away and every row of a database.
  // Most briefs keep each idea inside a toggle or a row, so those are fetched too.
  const asked = new Set<string>();
  const queried = new Set<string>();
  for (let round = 0; round < 12 && Object.keys(blocks).length < NOTION_MAX_BLOCKS; round += 1) {
    let { reached, missing } = notionReach(blocks, pageId, tables, asked);
    let grew = false;
    for (const id of reached) {
      const block = notionValue(blocks[id]);
      if (!isTable(block?.type) || queried.has(id) || queried.size >= NOTION_MAX_TABLES) continue;
      queried.add(id);
      const collectionId = tableIdOf(block);
      const viewId = block?.view_ids?.[0];
      const spaceId = block?.space_id ?? blocks[id]?.spaceId;
      if (!collectionId || !viewId) continue;
      const res = await call('queryCollection', {
        collection: { id: collectionId, spaceId },
        collectionView: { id: viewId, spaceId },
        loader: { type: 'reducer', reducers: { collection_group_results: { type: 'results', limit: 100 } }, searchQuery: '', userTimeZone: 'UTC' },
      }).catch(() => null);
      if (!res?.ok) continue;
      const json = (await res.json().catch(() => null)) as { result?: { reducerResults?: { collection_group_results?: { blockIds?: string[] } } }; recordMap?: RecordMap } | null;
      take(json?.recordMap);
      const record = collections[collectionId]?.value;
      const collection = record?.value && typeof record.value === 'object' ? record.value : record;
      tables[id] = { name: notionPlain(collection?.name).trim(), schema: collection?.schema ?? {}, rows: json?.result?.reducerResults?.collection_group_results?.blockIds ?? [] };
      grew = true;
    }
    if (grew) ({ missing } = notionReach(blocks, pageId, tables, asked));
    missing = missing.slice(0, 400);
    if (!missing.length && !grew) break;
    missing.forEach((id) => asked.add(id));
    for (let i = 0; i < missing.length; i += 100) {
      const res = await call('syncRecordValuesMain', { requests: missing.slice(i, i + 100).map((id) => ({ pointer: { table: 'block', id }, version: -1 })) }).catch(() => null);
      if (!res?.ok) continue;
      take(((await res.json().catch(() => null)) as { recordMap?: RecordMap } | null)?.recordMap);
    }
  }
  const { title, text } = notionToText(blocks, pageId, tables);
  if (text.length < 40) throw new DocReadError(PRIVATE_NOTION);
  const name = title || 'Notion page';

  // The pictures on the page (reference screenshots, example posts), for the model to look at.
  const images: ReadDoc[] = [];
  const pictures = notionReach(blocks, pageId, tables, asked).reached.filter((id) => notionValue(blocks[id])?.type === 'image').slice(0, NOTION_MAX_IMAGES);
  if (pictures.length) {
    const sources = pictures.map((id) => ({ id, url: notionPlain(notionValue(blocks[id])?.properties?.source).trim(), spaceId: notionValue(blocks[id])?.space_id ?? blocks[id]?.spaceId }));
    const signed = await call('getSignedFileUrls', { urls: sources.map((s) => ({ url: s.url, permissionRecord: { table: 'block', id: s.id, spaceId: s.spaceId } })) })
      .then(async (res) => (res.ok ? ((await res.json().catch(() => null)) as { signedUrls?: (string | null)[] } | null)?.signedUrls ?? [] : []))
      .catch(() => [] as (string | null)[]);
    await Promise.all(sources.map(async (s, i) => {
      const href = signed[i] || (/^https?:\/\//i.test(s.url) ? s.url : '');
      if (!href) return;
      try {
        const res = await get(fetcher, href);
        if (!res.ok) return;
        const bytes = new Uint8Array(await res.arrayBuffer());
        const mediaType = imageType(bytes);
        if (!mediaType || bytes.length > MAX_IMAGE_BYTES) return;
        images[i] = { kind: 'image', name: `Picture ${i + 1} in ${name}`, base64: toBase64(bytes), mediaType };
      } catch {
        // A picture that does not load is left out; the text still stands.
      }
    }));
  }
  return [{ kind: 'text', name, text: text.slice(0, MAX_DOC_CHARS) }, ...images.filter(Boolean)];
}

function titleOf(html: string): string {
  return decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/**
 * Reads a link the manager pasted: the document first, then anything inside
 * it that its text does not carry. Google and Notion go through their own
 * export paths; anything else is fetched as a file or a page.
 */
export async function readLinkAll(raw: string, fetcher: Fetcher = fetch): Promise<ReadDoc[]> {
  let url: URL;
  try {
    url = assertSafePublicHttpUrl(raw.trim());
  } catch {
    throw new DocReadError('That link is not a web address Noni can open.');
  }

  const google = googleExport(url);
  if (google) {
    const res = await get(fetcher, google.href).catch(() => null);
    const type = res?.headers.get('content-type') ?? '';
    // A private file answers with a sign-in page instead of the export.
    if (!res || !res.ok || /text\/html/i.test(type) || /accounts\.google\.com/.test(res.url)) throw new DocReadError(PRIVATE_GOOGLE);
    const named = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(res.headers.get('content-disposition') ?? '')?.[1];
    return readFile(await bodyBytes(res, 'That Google file'), named ? decodeURIComponent(named) : google.name, type);
  }

  const notion = notionPageId(url);
  if (notion) return await readNotion(fetcher, notion);

  // A Dropbox share link serves a preview page unless asked for the file.
  if (/(^|\.)dropbox\.com$/i.test(url.hostname)) url.searchParams.set('dl', '1');

  const res = await get(fetcher, url.href).catch(() => null);
  if (!res) throw new DocReadError('That link did not answer. Check it opens in a private browser window, or upload the file instead.');
  if (res.status === 401 || res.status === 403) throw new DocReadError('That link needs a sign-in. Make it public, or upload the file instead.');
  if (!res.ok) throw new DocReadError(`That link answered with an error (${res.status}). Check it, or upload the file instead.`);
  const type = res.headers.get('content-type') ?? '';
  const fileName = decodeURIComponent(new URL(res.url || url.href).pathname.split('/').filter(Boolean).pop() ?? '') || url.hostname;
  if (!/text\/html/i.test(type)) return readFile(await bodyBytes(res, 'That file'), fileName, type);

  const html = await res.text();
  const text = htmlToText(html);
  // A page that is drawn by script has almost nothing in its HTML.
  if (text.length < 200) throw new DocReadError('That page could not be read from its link. Export it as a PDF, or copy the text and paste it in.');
  return [{ kind: 'text', name: titleOf(html) || url.hostname, text: text.slice(0, MAX_DOC_CHARS) }];
}

/** The document a link points to, without what is inside it. */
export async function readLink(raw: string, fetcher: Fetcher = fetch): Promise<ReadDoc> {
  return (await readLinkAll(raw, fetcher))[0];
}
