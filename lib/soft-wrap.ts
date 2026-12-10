/**
 * Lines that wrap on their own, treated the way TikTok treats a typed return:
 * a backspace at the start of one pulls it onto the line above. A wrapped
 * line starts after a space, not a return, so deleting that space alone only
 * glues two words together and the text wraps again at the same width. The
 * editor reads where its lines start, and on that backspace it pins every
 * other wrap as a real return and lets the text go wide.
 */

/**
 * Where the lines that wrapped on their own start, as offsets into `text`,
 * from the laid out lines. Null when the lines do not add up to the text, so
 * a layout of older text is never read against newer text.
 */
export function softLineStarts(text: string, lines: readonly string[]): number[] | null {
  const starts: number[] = [];
  let at = 0;
  for (const line of lines) {
    if (text.slice(at, at + line.length) !== line) return null;
    if (at > 0 && text[at - 1] !== '\n') starts.push(at);
    at += line.length;
  }
  return at === text.length ? starts : null;
}

/**
 * The text after a backspace at the start of a wrapped line, or null when the
 * change from `prev` to `next` is anything else. The space before the line is
 * gone, as typed; every other wrap that follows a space becomes a return (the
 * same length, so nothing after it moves), which keeps those lines where they
 * are once the text is wider.
 */
export function joinSoftLine(prev: string, next: string, soft: readonly number[]): string | null {
  if (next.length !== prev.length - 1) return null;
  let d = 0;
  while (d < next.length && prev[d] === next[d]) d++;
  if (prev.slice(d + 1) !== next.slice(d)) return null;
  if (prev[d] !== ' ' || !soft.includes(d + 1)) return null;
  const chars = prev.split('');
  for (const s of soft) {
    if (s !== d + 1 && chars[s - 1] === ' ') chars[s - 1] = '\n';
  }
  chars.splice(d, 1);
  return chars.join('');
}
