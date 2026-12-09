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
