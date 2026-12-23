import type { PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

/**
 * Where every character of a page is, letter by letter. pdf.js decodes the fonts (which character, which width);
 * this module replays the drawing operators to follow the position. Used to edit text and to find what to redact.
 *
 * Coordinates are PDF user space: points, y growing upwards, before the rotation of the page.
 */

type Matrix = [number, number, number, number, number, number];
export interface Box { x: number; y: number; width: number; height: number }

export interface Glyph {
  /** One character, several for a ligature ("fi"), or UNDECODED when the PDF does not say what it draws. */
  char: string;
  /** Advance in thousandths of the font size, as the PDF font declares it. */
  width: number;
  /** A one-byte space (code 32): the only character that word spacing applies to. */
  isWordSpace: boolean;
  /** False when the font has no drawing for it: it shows as an empty box or nothing. */
  inFont: boolean;
}

/** One text-showing operator (Tj, TJ, ' or "). */
export interface ShowOperation {
  /** Rank among the text operators of the page's own content, or undefined inside a form or an annotation. */
  index: number | undefined;
  fontId: string;
  /** Type 3 fonts (drawn glyphs) and vertical writing cannot be edited. */
  editableFont: boolean;
  /** Rendering mode 3: text that is there but not drawn (the text layer of an OCR). */
  invisible: boolean;
  fontSize: number;
  charSpacing: number;
  wordSpacing: number;
  horizontalScale: number;
  rise: number;
  /** Glyphs, and the numbers of TJ between them (thousandths of the font size, positive moves back). */
  items: (Glyph | number)[];
  /** Text space → user space, at the start of the operator. */
  matrix: Matrix;
}

/** Stands for drawn letters whose meaning the PDF does not give (some ligatures): shown as a box. */
export const UNDECODED = "\uFFFD";

function readableChar(unicode: string): string {
  if (unicode === "" || /[\0-\x08\uE000-\uF8FF\uFFFD]/.test(unicode)) return UNDECODED;
  // "ﬁ", a single character, reads as the two letters people type.
  return /^[\uFB00-\uFB06]$/.test(unicode) ? unicode.normalize("NFKD") : unicode;
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
/** Room above and below the baseline, in font sizes: covers accents and descenders of usual fonts. */
const ASCENT = 0.95;
const DESCENT = 0.27;

export function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}

export const applyMatrix = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

type TextStyle = Pick<ShowOperation, "fontSize" | "charSpacing" | "wordSpacing" | "horizontalScale">;

/** How far one item moves the pen, in text space. */
export function advanceOf(item: Glyph | number, style: TextStyle): number {
  if (typeof item === "number") return (-item / 1000) * style.fontSize * style.horizontalScale;
  return ((item.width / 1000) * style.fontSize + style.charSpacing + (item.isWordSpace ? style.wordSpacing : 0)) * style.horizontalScale;
}

/** The rectangle around one glyph (its bounding box when the text is rotated). */
export function glyphBox(show: ShowOperation, x: number, advance: number): Box {
  const corners = [
    applyMatrix(show.matrix, x, show.rise - DESCENT * show.fontSize), applyMatrix(show.matrix, x + advance, show.rise - DESCENT * show.fontSize),
    applyMatrix(show.matrix, x, show.rise + ASCENT * show.fontSize), applyMatrix(show.matrix, x + advance, show.rise + ASCENT * show.fontSize),
  ];
  const xs = corners.map(([cornerX]) => cornerX);
  const ys = corners.map(([, cornerY]) => cornerY);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

export function unionBox(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y };
}

/** Replays the operators of a page. `annotations`: also read the text of form fields and comments. */
export async function readShowOperations(page: PDFPageProxy, { annotations = false } = {}): Promise<ShowOperation[]> {
  const { AnnotationMode, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const list = await page.getOperatorList({ annotationMode: annotations ? AnnotationMode.ENABLE : AnnotationMode.DISABLE });

  const initial = {
    ctm: IDENTITY, fontId: "", fontSize: 0, charSpacing: 0, wordSpacing: 0, horizontalScale: 1, rise: 0, leading: 0, mode: 0,
  };
  let state = { ...initial };
  const stack: (typeof state)[] = [];
  let textMatrix = IDENTITY;
  let lineMatrix = IDENTITY;
  /** Depth of nested forms and annotations: 0 is the page's own content. */
  let depth = 0;
  let index = 0;
  const shows: ShowOperation[] = [];

  const save = () => stack.push({ ...state });
  const restore = () => { state = stack.pop() ?? state; };
  const transform = (matrix: ArrayLike<number>) => { state.ctm = multiply(Array.from(matrix) as Matrix, state.ctm); };
  const moveLine = (x: number, y: number) => { textMatrix = lineMatrix = multiply([1, 0, 0, 1, x, y], lineMatrix); };
  const setFont = (id: string, size: number) => { state.fontId = id; state.fontSize = size; };

  for (const [position, operator] of list.fnArray.entries()) {
    const args = (list.argsArray[position] ?? []) as any[];
    switch (operator) {
      case OPS.save: save(); break;
      case OPS.restore: restore(); break;
      case OPS.transform: transform(args); break;
      case OPS.paintFormXObjectBegin:
        save();
        depth++;
        if (args[0]) transform(args[0]);
        break;
      case OPS.paintFormXObjectEnd: depth--; restore(); break;
      case OPS.beginAnnotation:
        save();
        depth++;
        state = { ...initial };
        if (args[1]) {
          transform(args[2]);
          transform(args[3]);
        }
        break;
      case OPS.endAnnotation: depth--; restore(); break;
      case OPS.beginText: textMatrix = lineMatrix = IDENTITY; break;
      case OPS.setTextMatrix: textMatrix = lineMatrix = Array.from((args.length === 6 ? args : args[0]) as ArrayLike<number>) as Matrix; break;
      case OPS.moveText: moveLine(args[0], args[1]); break;
      case OPS.setLeadingMoveText: state.leading = -args[1]; moveLine(args[0], args[1]); break;
      case OPS.setLeading: state.leading = args[0]; break;
      case OPS.nextLine: moveLine(0, -state.leading); break;
      case OPS.setCharSpacing: state.charSpacing = args[0]; break;
      case OPS.setWordSpacing: state.wordSpacing = args[0]; break;
      case OPS.setHScale: state.horizontalScale = args[0] / 100; break;
      case OPS.setTextRise: state.rise = args[0]; break;
      case OPS.setTextRenderingMode: state.mode = args[0]; break;
      case OPS.setFont: setFont(args[0], args[1]); break;
      case OPS.setGState:
        for (const [key, value] of args[0] as [string, any][]) if (key === "Font") setFont(value[0], value[1]);
        break;
      case OPS.showText: {
        const font = page.commonObjs.has(state.fontId) ? page.commonObjs.get(state.fontId) : undefined;
        const show: ShowOperation = {
          index: depth === 0 ? index++ : undefined,
          fontId: state.fontId,
          editableFont: font !== undefined && !font.isType3Font && !font.vertical,
          invisible: state.mode === 3,
          fontSize: state.fontSize,
          charSpacing: state.charSpacing,
          wordSpacing: state.wordSpacing,
          horizontalScale: state.horizontalScale,
          rise: state.rise,
          items: (args[0] as any[]).map((item) =>
            typeof item === "number" ? item : { char: readableChar(item.unicode), width: item.width, isWordSpace: item.isSpace, inFont: item.isInFont }),
          matrix: multiply(textMatrix, state.ctm),
        };
        shows.push(show);
        const advance = show.items.reduce<number>((total, item) => total + advanceOf(item, show), 0);
        textMatrix = multiply([1, 0, 0, 1, advance, 0], textMatrix);
        break;
      }
    }
  }
  return shows;
}

/** A character with its place on the page. `gap` characters are spaces that the PDF makes by moving the pen. */
export interface PlacedChar { char: string; box: Box }

/**
 * The text of a page as lines of placed characters, whatever the fonts, to search in it: a name can change
 * font in the middle, or be written letter by letter.
 */
export function placedLines(shows: ShowOperation[]): PlacedChar[][] {
  const lines: { chars: PlacedChar[]; baseline: number; size: number; end: number; vertical: boolean }[] = [];
  for (const show of shows) {
    const vertical = Math.abs(show.matrix[1]) > Math.abs(show.matrix[0]);
    const size = Math.hypot(show.matrix[2], show.matrix[3]) * Math.abs(show.fontSize);
    let x = 0;
    for (const item of show.items) {
      const advance = advanceOf(item, show);
      if (typeof item !== "number") {
        const box = glyphBox(show, x, advance);
        const [originX, originY] = applyMatrix(show.matrix, x, 0);
        const baseline = vertical ? originX : originY;
        const start = vertical ? box.y : box.x;
        const line = lines.findLast((other) => other.vertical === vertical && Math.abs(other.baseline - baseline) < 0.4 * Math.max(size, other.size));
        const placed = { char: item.char, box };
        if (!line) lines.push({ chars: [placed], baseline, size, vertical, end: start + (vertical ? box.height : box.width) });
        else {
          line.chars.push(placed);
          line.end = start + (vertical ? box.height : box.width);
        }
      }
      x += advance;
    }
  }
  return lines.map(({ chars, size, vertical }) => {
    const start = (char: PlacedChar) => (vertical ? char.box.y : char.box.x);
    const length = (char: PlacedChar) => (vertical ? char.box.height : char.box.width);
    const sorted = [...chars].sort((a, b) => start(a) - start(b));
    return sorted.flatMap((char, position) => {
      const previous = sorted[position - 1];
      const gap = previous ? start(char) - start(previous) - length(previous) : 0;
      const needsSpace = gap > 0.15 * size && previous!.char.trim() !== "" && char.char.trim() !== "";
      return needsSpace ? [{ char: " ", box: previous!.box }, char] : [char];
    });
  });
}
