import { type Box, type PlacedChar, UNDECODED, unionBox } from "./page-text";

/** Personal data that has a recognisable shape. A box (undecoded letter) counts as a letter. */
export const PATTERNS = {
  email: /[\p{L}\p{N}._%+\-\uFFFD]+@[\p{L}\p{N}.\-\uFFFD]+/gu,
  phone: /(?:\+|\b00)\d{1,3}(?:[\s.\-]?\(0\))?(?:[\s.\-]?\d{1,4}){3,6}|\b0\d(?:[\s.\-]?\d{2}){4}\b/g,
  iban: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/g,
  card: /\b(?:\d{4}[\s-]?){3}\d{4}\b/g,
  // French social security number.
  nir: /\b[12]\s?\d{2}\s?\d{2}\s?\d[\dAB]\s?\d{3}\s?\d{3}(?:\s?\d{2})?\b/g,
};
export type PatternName = keyof typeof PATTERNS;

/** Same letters whatever the case and the accents: "élodie" finds "ELODIE". */
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The boxes around every match in the lines of a page, one box per match. */
export function findBoxes(lines: PlacedChar[][], texts: string[], patterns: PatternName[]): Box[] {
  const queries = texts.map((text) => fold(text.trim()).replace(/\s+/g, " ")).filter(Boolean);
  return lines.flatMap((line) => {
    const matches = [...queries.flatMap((query) => findQuery(line, query)), ...patterns.flatMap((name) => findPattern(line, PATTERNS[name]))];
    return matches.map(([from, to]) => unionBox(line.slice(from, to).map((char) => char.box)));
  });
}

function findQuery(line: PlacedChar[], query: string): [number, number][] {
  const found: [number, number][] = [];
  for (let from = 0; from < line.length; from++) {
    // The query can start inside a ligature: "in" in "fin", drawn as "fi" + "n".
    const first = fold(line[from]!.char);
    for (let skipped = 0; skipped < Math.max(1, first.length); skipped++) {
      const to = matchEnd(line, from, query, 0, skipped);
      if (to === undefined) continue;
      found.push([from, to]);
      from = to - 1;
      break;
    }
  }
  return found;
}

/** Index after the last matched character, or undefined. An undecoded drawing can stand for 1 to 3 letters. */
function matchEnd(line: PlacedChar[], index: number, query: string, done: number, skipped = 0): number | undefined {
  if (done >= query.length) return index;
  const placed = line[index];
  if (!placed) return undefined;
  if (query[done] === " ") {
    let next = index;
    while (line[next]?.char.trim() === "") next++;
    return matchEnd(line, next, query, done + 1);
  }
  if (placed.char === UNDECODED) {
    for (const length of [1, 2, 3]) {
      const end = matchEnd(line, index + 1, query, done + length);
      if (end !== undefined) return end;
    }
    return undefined;
  }
  const char = fold(placed.char).slice(skipped);
  const rest = query.slice(done);
  return char !== "" && (rest.startsWith(char) || char.startsWith(rest)) ? matchEnd(line, index + 1, query, done + char.length) : undefined;
}

function findPattern(line: PlacedChar[], pattern: RegExp): [number, number][] {
  const starts: number[] = [];
  let text = "";
  for (const { char } of line) {
    starts.push(text.length);
    text += char;
  }
  return [...text.matchAll(pattern)].map((match) => {
    const from = starts.findLastIndex((start) => start <= match.index);
    const end = starts.findIndex((start) => start >= match.index + match[0].length);
    return [from, end < 0 ? line.length : end];
  });
}
