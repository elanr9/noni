/**
 * How wide words set in the classic text face are (TikTokSans-Bubble.ttf, the face TikTok's own text tool uses), so a
 * line can be broken where it will really break without drawing it first. Advances are read from the font file, in
 * thousandths of the font size, for the printable ASCII letters in order from the space. Checked against the phone:
 * "COLLEGE SOCCER IN" at size 26 measures 254 px and counts 255.
 */
const ADVANCE = [215,322,441,677,570,855,737,235,354,354,497,631,279,385,279,371,618,431,588,606,643,572,597,516,619,597,279,308,631,631,631,551,944,672,628,727,688,536,514,737,693,256,524,669,520,870,710,795,620,795,658,600,571,677,658,973,700,642,634,330,371,330,554,437,298,530,595,538,595,549,375,586,554,226,243,549,226,846,554,587,595,595,342,465,365,544,541,772,555,536,494,380,238,380,631];

/** The width of one line in multiples of the font size. An emoji counts as a full square; a letter outside the table as an average one. */
export function classicWidth(line: string): number {
  let w = 0;
  for (const ch of line) {
    const c = ch.codePointAt(0) ?? 0;
    if (c >= 32 && c < 127) w += ADVANCE[c - 32];
    // Joiners and variation marks draw nothing by themselves.
    else if (c === 0x200d || (c >= 0xfe00 && c <= 0xfe0f)) w += 0;
    // A flag is two of these, drawn as one emoji a little wider than a square.
    else if (c >= 0x1f1e6 && c <= 0x1f1ff) w += 620;
    else if (c > 0x2190) w += 1180;
    else w += 600;
  }
  return w / 1000;
}
