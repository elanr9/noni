/**
 * A name typed in all capitals or all lowercase, shown the way a name is written:
 * "MATILDE GIORDANI" is "Matilde Giordani". A name with mixed case is left as typed.
 */
export function tidyName(name: string): string {
  const n = name.trim();
  if (!/\p{L}/u.test(n)) return n;
  if (n !== n.toUpperCase() && n !== n.toLowerCase()) return n;
  return n.toLowerCase().replace(/(^|[\s\-'’.])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
}

/** A channel's name as it is shown: no "#", spaces for dashes, a capital first. "ugc-tips" is "Ugc tips". */
export function channelTitle(slug: string | null | undefined): string {
  const n = (slug ?? '').replace(/^#/, '').replace(/[-_]+/g, ' ').trim() || 'channel';
  return n.charAt(0).toUpperCase() + n.slice(1);
}
