import { diffArrays } from "diff";
import type { PDFDict, PDFDocument, PDFFont, PDFPage, PDFRef } from "pdf-lib";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { t } from "../i18n";
import { OperationError } from "../operations/types";
import { findTextOperators, type TextOperator } from "./content-stream";
import { advanceOf, applyMatrix, type Box, type Glyph, glyphBox, readShowOperations, type ShowOperation, UNDECODED, unionBox } from "./page-text";

/**
 * Changes the text of a PDF with the fonts it already has.
 *
 * A PDF has no paragraphs, only operators that draw a few characters at a place. Neighbouring operators with the
 * same style are shown to the user as one segment (a line, or a part of it). Editing a segment rewrites the
 * operators it is made of; everything else in the page stays byte for byte.
 *
 * The font is never replaced by a similar one. Most PDFs embed only the letters they use, so a new letter may be
 * missing: the edit is then refused, unless the caller gives the complete font file of the same name.
 *
 * shortcut: a segment stays on its line: no reflow of the paragraph. Text inside forms (reused blocks) is left
 * out, and so is /ActualText (a hidden copy for screen readers in some tagged PDFs).
 */

export interface TextSegment {
  /** Stable for a given file: rank of its first operator in the page. */
  id: number;
  text: string;
  fontName: string;
  fontSize: number;
  /** In points, before the rotation of the page. */
  box: Box;
}

export interface TextEdit { page: number; segment: number; text: string }

/** A letter of a segment. `code` is undefined for a space the PDF makes by moving the pen. */
interface Letter { char: string; code: string | undefined; width: number; isWordSpace: boolean; /** TJ number written after it. */ adjust: number }

interface Segment extends TextSegment {
  shows: ShowOperation[];
  operators: TextOperator[];
  letters: Letter[];
}

/** Characters a font can write, with the code and width of each. */
type Alphabet = Map<string, { code: string; width: number; isWordSpace: boolean }>;

/** Gaps, in font sizes: above the first one the reader sees a space, above the second one another column. */
const SPACE_GAP = 0.15;
const COLUMN_GAP = 1.2;
const DEFAULT_SPACE = 250;

/** The name without the subset tag: "ABCDEF+Calibri-Bold" → "Calibri-Bold". */
const plainFontName = (name: string) => name.replace(/^[A-Z]{6}\+/, "");
/** Programs write the same name differently: "Arial,Bold" or "Arial-Bold", and pdf-lib adds a number ("Arial-1234"). */
const normalizeFontName = (name: string) => plainFontName(name).replace(/-\d+$/, "").toLowerCase().replace(/[^a-z0-9]/g, "");
export const isSameFont = (a: string, b: string) => normalizeFontName(a) === normalizeFontName(b);

export class PdfTextEditor {
  private readonly pages = new Map<number, Promise<{ segments: Segment[]; stream: string }>>();
  private readonly alphabets = new Map<string, Alphabet>();
  private readonly undecoded = new Map<string, string>();
  private scannedAllPages = false;

  private constructor(private readonly bytes: Uint8Array, private readonly pdf: PDFDocumentProxy, private readonly doc: PDFDocument) {}

  /** `pdf` is the same file, opened by pdf.js. */
  static async open(bytes: Uint8Array, pdf: PDFDocumentProxy): Promise<PdfTextEditor> {
    const { PDFDocument } = await import("pdf-lib");
    return new PdfTextEditor(bytes, pdf, await PDFDocument.load(bytes, { updateMetadata: false }));
  }

  /** The editable texts of a page. */
  async segments(pageNumber: number): Promise<TextSegment[]> {
    const { segments } = await this.readPage(pageNumber);
    return segments.map(({ id, text, fontName, fontSize, box }) => ({ id, text, fontName, fontSize, box }));
  }

  /** The characters of `text` that the font of the segment cannot write: none means the edit is possible as is. */
  async missingCharacters({ page, segment: id, text }: TextEdit): Promise<string[]> {
    const segment = await this.findSegment(page, id);
    if (rewrite(segment, text, await this.alphabetOf(page, segment)).missing.length === 0) return [];
    // The letter may be used on another page: the same font has it then.
    await this.scanAllPages();
    return rewrite(segment, text, await this.alphabetOf(page, segment)).missing;
  }

  /** The PDF with the edits. `fonts`: complete font files, for the segments whose own font lacks a letter. */
  async apply(edits: TextEdit[], fonts: Uint8Array[] = []): Promise<Uint8Array> {
    const { PDFDocument } = await import("pdf-lib");
    // A fresh copy each time: the preview applies the edits again and again on the original file.
    const doc = await PDFDocument.load(this.bytes, { updateMetadata: false });
    const completeFonts = await embedFonts(doc, fonts);

    for (const pageNumber of new Set(edits.map((edit) => edit.page))) {
      const { stream } = await this.readPage(pageNumber);
      const page = doc.getPage(pageNumber - 1);
      const replacements: { start: number; end: number; text: string }[] = [];
      for (const edit of edits.filter((candidate) => candidate.page === pageNumber)) {
        const segment = await this.findSegment(pageNumber, edit.segment);
        const missing = await this.missingCharacters(edit);
        const written = missing.length === 0
          ? writeWithOwnFont(segment, edit.text, await this.alphabetOf(pageNumber, segment))
          : writeWithCompleteFont(segment, edit.text, missing, completeFonts, page);
        for (const [position, operator] of segment.operators.entries()) {
          const own = segment.shows[position]!;
          const width = own.items.reduce<number>((total, item) => total + advanceOf(item, own), 0);
          const body = position === 0 ? written.body : [];
          // The pen ends where the original operator left it, so what follows does not move.
          const back = ((position === 0 ? written.width : 0) - width) / (own.fontSize * own.horizontalScale) * 1000;
          replacements.push({ start: operator.start, end: operator.end, text: showArray(operator, body, back, position === 0 ? written.fontOperands : undefined) });
        }
      }
      replacements.sort((a, b) => b.start - a.start);
      let edited = stream;
      for (const { start, end, text } of replacements) edited = edited.slice(0, start) + text + edited.slice(end);
      await replaceContents(doc, page, edited);
    }
    return doc.save();
  }

  private async findSegment(page: number, id: number): Promise<Segment> {
    const segment = (await this.readPage(page)).segments.find((candidate) => candidate.id === id);
    if (!segment) throw new OperationError("Ce texte n'existe plus dans le PDF : recommencez la modification.");
    return segment;
  }

  private readPage(pageNumber: number) {
    let page = this.pages.get(pageNumber);
    if (!page) this.pages.set(pageNumber, (page = this.loadPage(pageNumber)));
    return page;
  }

  private async loadPage(pageNumber: number): Promise<{ segments: Segment[]; stream: string }> {
    const page: PDFPageProxy = await this.pdf.getPage(pageNumber);
    const shows = (await readShowOperations(page)).filter((show) => show.index !== undefined);
    const stream = await readContents(this.doc.getPage(pageNumber - 1));
    const operators = findTextOperators(stream);
    // Both readings of the page must agree, or an edit could land on the wrong text.
    if (operators.length !== shows.length) return { segments: [], stream };
    for (const [position, show] of shows.entries()) {
      this.nameUndecoded(show, operators[position]!);
      this.learn(show, operators[position]!);
    }
    const segments = groupSegments(shows, operators);
    for (const segment of segments) segment.fontName = await baseFontName(this.doc.getPage(pageNumber - 1), segment.operators[0]!.fontKey);
    return { segments, stream };
  }

  /**
   * Gives each undecoded drawing its own private character, so that it survives an edit around it:
   * the user sees a box, and that box is written back as the same drawing.
   */
  private nameUndecoded(show: ShowOperation, operator: TextOperator): void {
    for (const { glyph, code } of codesOf(show, operator) ?? []) {
      if (glyph.char !== UNDECODED) continue;
      const key = `${show.fontId} ${code}`;
      if (!this.undecoded.has(key)) this.undecoded.set(key, String.fromCharCode(0xe000 + (this.undecoded.size % 0x1900)));
      glyph.char = this.undecoded.get(key)!;
    }
  }

  /** Remembers how each font writes the characters seen: those are sure to be in the file. */
  private learn(show: ShowOperation, operator: TextOperator): void {
    const codes = codesOf(show, operator);
    if (!codes) return;
    const alphabet = this.alphabets.get(show.fontId) ?? new Map();
    this.alphabets.set(show.fontId, alphabet);
    for (const { glyph, code } of codes) {
      if (glyph.inFont && !alphabet.has(glyph.char)) alphabet.set(glyph.char, { code, width: glyph.width, isWordSpace: glyph.isWordSpace });
    }
  }

  private async scanAllPages(): Promise<void> {
    if (this.scannedAllPages) return;
    this.scannedAllPages = true;
    for (let pageNumber = 1; pageNumber <= this.pdf.numPages; pageNumber++) await this.readPage(pageNumber);
  }

  private async alphabetOf(pageNumber: number, segment: Segment): Promise<Alphabet> {
    const seen = this.alphabets.get(segment.shows[0]!.fontId) ?? new Map();
    const complete = await completeAlphabet(this.doc.getPage(pageNumber - 1), segment.operators[0]!.fontKey);
    return new Map([...complete, ...seen]);
  }
}

/** The code of each glyph, or undefined when they cannot be matched (variable-length codes). */
function codesOf(show: ShowOperation, operator: TextOperator): { glyph: Glyph; code: string }[] | undefined {
  const glyphs = show.items.filter((item) => typeof item !== "number");
  const size = operator.codes.length / glyphs.length;
  if (glyphs.length === 0 || (size !== 1 && size !== 2)) return undefined;
  return glyphs.map((glyph, position) => ({ glyph, code: operator.codes.slice(position * size, (position + 1) * size) }));
}

/** Joins the operators that draw one piece of text: same style, same line, side by side. */
function groupSegments(shows: ShowOperation[], operators: TextOperator[]): Segment[] {
  const segments: Segment[] = [];
  let previousEnd = 0;
  let previous: ShowOperation | undefined;
  for (const [position, show] of shows.entries()) {
    const operator = operators[position]!;
    const codes = codesOf(show, operator);
    if (!codes || !show.editableFont || show.invisible || show.fontSize === 0 || show.horizontalScale === 0) {
      previous = undefined;
      continue;
    }

    // Where this operator starts, seen from the previous one: along its line, in its own units.
    const unit = (show.fontSize * show.horizontalScale) / 1000;
    const place = previous && sameStyle(previous, show, operators[position - 1]!, operator) ? relativeStart(previous, show) : undefined;
    const gap = place ? (place.x - previousEnd) / unit / 1000 : 0;
    const continues = place !== undefined && Math.abs(place.y) < 0.05 * Math.abs(show.fontSize) && gap > -0.3 && gap < COLUMN_GAP;

    const letters = lettersOf(show, codes);
    const width = show.items.reduce<number>((total, item) => total + advanceOf(item, show), 0);
    const box = unionBox([glyphBox(show, 0, width)]);
    if (continues) {
      const segment = segments.at(-1)!;
      joinLetters(segment.letters, letters, -gap * 1000);
      segment.shows.push(show);
      segment.operators.push(operator);
      segment.box = unionBox([segment.box, box]);
    } else {
      const fontSize = Math.hypot(show.matrix[2], show.matrix[3]) * Math.abs(show.fontSize);
      segments.push({ id: show.index!, text: "", fontName: "", fontSize, box, shows: [show], operators: [operator], letters });
    }
    previous = show;
    previousEnd = width;
  }
  for (const segment of segments) segment.text = segment.letters.map((letter) => letter.char).join("");
  return segments.filter((segment) => segment.text.trim() !== "");
}

function sameStyle(a: ShowOperation, b: ShowOperation, aOperator: TextOperator, bOperator: TextOperator): boolean {
  return a.fontId === b.fontId && aOperator.fontKey === bOperator.fontKey && a.fontSize === b.fontSize && a.charSpacing === b.charSpacing
    && a.wordSpacing === b.wordSpacing && a.horizontalScale === b.horizontalScale && a.rise === b.rise
    && a.matrix.slice(0, 4).every((value, index) => Math.abs(value - b.matrix[index]!) < 1e-3);
}

/** Origin of `next` in the text space of `show`. */
function relativeStart(show: ShowOperation, next: ShowOperation): { x: number; y: number } | undefined {
  const [a, b, c, d] = show.matrix;
  const determinant = a * d - b * c;
  if (Math.abs(determinant) < 1e-9) return undefined;
  const [originX, originY] = applyMatrix(show.matrix, 0, 0);
  const [x, y] = applyMatrix(next.matrix, 0, 0);
  return { x: (d * (x - originX) - c * (y - originY)) / determinant, y: (a * (y - originY) - b * (x - originX)) / determinant };
}

/** The letters of one operator; a wide move of the pen between two letters reads as a space. */
function lettersOf(show: ShowOperation, codes: { glyph: Glyph; code: string }[]): Letter[] {
  const letters: Letter[] = [];
  let glyphIndex = 0;
  let adjust = 0;
  for (const item of show.items) {
    if (typeof item === "number") {
      adjust += item;
      continue;
    }
    const { glyph, code } = codes[glyphIndex++]!;
    joinLetters(letters, [{ char: glyph.char, code, width: glyph.width, isWordSpace: glyph.isWordSpace, adjust: 0 }], adjust);
    adjust = 0;
  }
  return letters;
}

function joinLetters(letters: Letter[], added: Letter[], adjust: number): void {
  const last = letters.at(-1);
  const isSpace = last && -adjust > SPACE_GAP * 1000 && last.char.trim() !== "" && added[0]?.char.trim() !== "";
  if (isSpace) letters.push({ char: " ", code: undefined, width: 0, isWordSpace: false, adjust });
  else if (last) last.adjust += adjust;
  letters.push(...added);
}

/** Cuts a text into what the font draws at once: ligatures ("fi") come first, as in the original. */
function cut(text: string, alphabet: Alphabet): string[] {
  const parts: string[] = [];
  for (let position = 0; position < text.length; ) {
    const single = String.fromCodePoint(text.codePointAt(position)!);
    const part = [3, 2].map((length) => text.slice(position, position + length)).find((candidate) => candidate.length > single.length && alphabet.has(candidate)) ?? single;
    parts.push(part);
    position += part.length;
  }
  return parts;
}

/**
 * The letters of the new text. The ones that did not change keep their own spacing (kerning, justification);
 * the new ones come from the alphabet. `missing`: what the font cannot write. A space never misses: the pen moves.
 */
function rewrite(segment: Segment, text: string, alphabet: Alphabet): { letters: Letter[]; missing: string[] } {
  const letters: Letter[] = [];
  const missing = new Set<string>();
  let old = 0;
  for (const change of diffArrays(segment.letters.map((letter) => letter.char), cut(text, alphabet))) {
    if (change.added) {
      for (const char of change.value) {
        const entry = alphabet.get(char) ?? (char === " " ? alphabet.get("\u00a0") : undefined);
        if (entry) letters.push({ char, ...entry, adjust: 0 });
        else if (char === " ") letters.push({ char, code: undefined, width: 0, isWordSpace: false, adjust: -DEFAULT_SPACE });
        else missing.add(char);
      }
      continue;
    }
    if (!change.removed) letters.push(...segment.letters.slice(old, old + change.count).map((letter) => ({ ...letter })));
    old += change.count;
    // The kerning of the last kept letter was made for the one that followed it.
    const last = letters.at(-1);
    if (last && last.char !== " " && old < segment.letters.length) last.adjust = 0;
  }
  return { letters, missing: [...missing] };
}

const widthOf = (letters: Letter[], style: ShowOperation) => letters.reduce(
  (total, letter) => total + (letter.code === undefined ? 0 : advanceOf({ ...letter, inFont: true }, style)) + advanceOf(letter.adjust, style), 0);

/** A line stretched to the margin (its spaces are widened) is stretched again to the same width, when it can be. */
function justifyAgain(segment: Segment, letters: Letter[]): void {
  const style = segment.shows[0]!;
  const spacesOf = (list: Letter[]) => list.filter((letter) => letter.char === " " && letter.code !== undefined);
  const originalSpaces = spacesOf(segment.letters);
  const spaces = spacesOf(letters);
  const isJustified = originalSpaces.length > 1 && originalSpaces.every((space) => space.adjust < -10);
  if (!isJustified || spaces.length === 0) return;
  for (const space of spaces) space.adjust = 0;
  const lacking = widthOf(segment.letters, style) - widthOf(letters, style);
  const adjust = -(lacking / spaces.length / (style.fontSize * style.horizontalScale)) * 1000;
  // Beyond that, the line is too short or too long to look right: it keeps normal spaces.
  if (adjust < 80 && adjust > -900) for (const space of spaces) space.adjust = adjust;
}

interface Written { /** Items of a TJ array. */ body: (string | number)[]; /** Advance, in text space. */ width: number; fontOperands?: string }

function writeWithOwnFont(segment: Segment, text: string, alphabet: Alphabet): Written {
  const { letters } = rewrite(segment, text, alphabet);
  if (text !== segment.text) justifyAgain(segment, letters);
  const body = letters.flatMap((letter) => [...(letter.code === undefined ? [] : [toHex(letter.code)]), ...(letter.adjust ? [letter.adjust] : [])]);
  return { body, width: widthOf(letters, segment.shows[0]!) };
}

interface CompleteFont { name: string; font: PDFFont; has: (char: string) => boolean }

/** The whole segment goes to the complete font: mixing two files of the same font could show. */
function writeWithCompleteFont(segment: Segment, text: string, missing: string[], fonts: CompleteFont[], page: PDFPage): Written {
  const complete = fonts.find((candidate) => isSameFont(candidate.name, segment.fontName));
  if (!complete) {
    throw new OperationError(t("La police {name} de ce PDF ne contient pas : {letters}. Fournissez le fichier de cette police, ou écrivez sans ces caractères.", { name: segment.fontName, letters: missing.join(" ") }));
  }
  const absent = [...new Set(text)].filter((char) => char !== " " && !complete.has(char));
  if (absent.length > 0) throw new OperationError(t("Même complète, la police {name} n'a pas : {letters}.", { name: segment.fontName, letters: absent.join(" ") }));

  const style = segment.shows[0]!;
  const body: (string | number)[] = [];
  let width = 0;
  for (const char of text) {
    body.push(`<${complete.font.encodeText(char).asString()}>`);
    width += advanceOf({ char, width: complete.font.widthOfTextAtSize(char, 1000), isWordSpace: false, inFont: true }, style);
    // Word spacing only works on one-byte codes: written by hand here, or a justified line would shrink.
    if (char === " " && style.wordSpacing) {
      const adjust = (-style.wordSpacing / style.fontSize) * 1000;
      body.push(adjust);
      width += advanceOf(adjust, style);
    }
  }
  const key = page.node.newFontDictionary("RohanFont", complete.font.ref).asString();
  return { body, width, fontOperands: `${key} ${segment.operators[0]!.fontOperands.split(/\s+/).at(-1)}` };
}

const toHex = (code: string) => `<${Array.from(code, (char) => char.charCodeAt(0).toString(16).padStart(2, "0")).join("")}>`;

/** The new operator, in place of the old one, with the side effects of ' (next line) and " (spacing) kept. */
function showArray(operator: TextOperator, body: (string | number)[], back: number, fontOperands?: string): string {
  const [wordSpacing, charSpacing] = operator.spacing.split(" ");
  const prefix = operator.operator === '"' ? `${wordSpacing} Tw ${charSpacing} Tc T* ` : operator.operator === "'" ? "T* " : "";
  const items = [...body, back].map((item) => (typeof item === "number" ? String(Number(item.toFixed(3))) : item)).join(" ");
  const show = `[${items}] TJ`;
  return ` ${prefix}${fontOperands ? `${fontOperands} Tf ${show} ${operator.fontOperands} Tf` : show} `;
}

const latin1 = (bytes: Uint8Array) => {
  let text = "";
  for (let index = 0; index < bytes.length; index += 0x8000) text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return text;
};

/** The streams that hold the drawing instructions of a page: one, or several to be read as one. */
async function contentStreams(page: PDFPage) {
  const { PDFArray, PDFRef } = await import("pdf-lib");
  const contents = page.node.get((await import("pdf-lib")).PDFName.of("Contents"));
  const target = contents instanceof PDFRef ? page.doc.context.lookup(contents) : contents;
  const entries = target instanceof PDFArray ? target.asArray() : contents ? [contents] : [];
  return { container: contents instanceof PDFRef ? contents : undefined, entries };
}

async function readContents(page: PDFPage): Promise<string> {
  const { decodePDFRawStream, PDFRawStream } = await import("pdf-lib");
  const { entries } = await contentStreams(page);
  return entries
    .map((entry) => page.doc.context.lookup(entry))
    .map((stream) => (stream instanceof PDFRawStream ? latin1(decodePDFRawStream(stream).decode()) : ""))
    .join("\n");
}

/** Writes the new instructions, and drops the old ones: the replaced text must not stay in the file. */
async function replaceContents(doc: PDFDocument, page: PDFPage, stream: string): Promise<void> {
  const { PDFName, PDFRef } = await import("pdf-lib");
  const refsOf = async (other: PDFPage) => {
    const { container, entries } = await contentStreams(other);
    return [container, ...entries].filter((entry): entry is PDFRef => entry instanceof PDFRef);
  };
  const old = await refsOf(page);
  const usedElsewhere = new Set((await Promise.all(doc.getPages().filter((other) => other !== page).map(refsOf))).flat());
  const bytes = Uint8Array.from(stream, (char) => char.charCodeAt(0));
  page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(bytes)));
  for (const ref of old) if (!usedElsewhere.has(ref)) doc.context.delete(ref);
}

async function lookupFont(page: PDFPage, fontKey: string): Promise<PDFDict | undefined> {
  const { PDFDict, PDFName } = await import("pdf-lib");
  return page.node.Resources()?.lookupMaybe(PDFName.of("Font"), PDFDict)?.lookupMaybe(PDFName.of(fontKey), PDFDict);
}

/** "Calibri-Bold". Composite fonts add the encoding to their own name: the font they are made from has the real one. */
async function baseFontName(page: PDFPage, fontKey: string): Promise<string> {
  const { PDFArray, PDFDict, PDFName } = await import("pdf-lib");
  const font = await lookupFont(page, fontKey);
  const descendant = font?.lookupMaybe(PDFName.of("DescendantFonts"), PDFArray)?.lookupMaybe(0, PDFDict);
  return plainFontName((descendant ?? font)?.lookupMaybe(PDFName.of("BaseFont"), PDFName)?.decodeText() ?? "");
}

/**
 * All the characters of a font that is not embedded (Helvetica, Arial… drawn by the reader itself), beyond those
 * the document uses. Empty for an embedded font: it may hold only some letters.
 */
async function completeAlphabet(page: PDFPage, fontKey: string): Promise<Alphabet> {
  const { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, StandardFonts } = await import("pdf-lib");
  const alphabet: Alphabet = new Map();
  const font = await lookupFont(page, fontKey);
  if (!font || font.lookupMaybe(PDFName.of("Subtype"), PDFName)?.asString() === "/Type0") return alphabet;
  const descriptor = font.lookupMaybe(PDFName.of("FontDescriptor"), PDFDict);
  if (["FontFile", "FontFile2", "FontFile3"].some((key) => descriptor?.has(PDFName.of(key)))) return alphabet;
  // Any other encoding would need its own table: the characters already seen are enough then.
  if (font.lookup(PDFName.of("Encoding")) !== PDFName.of("WinAnsiEncoding")) return alphabet;

  const baseFont = font.lookupMaybe(PDFName.of("BaseFont"), PDFName)?.decodeText() ?? "";
  const widths = font.lookupMaybe(PDFName.of("Widths"), PDFArray);
  const firstChar = font.lookupMaybe(PDFName.of("FirstChar"), PDFNumber)?.asNumber() ?? 0;
  const standardName = Object.values(StandardFonts).find((name) => name === baseFont);
  const standard = !widths && standardName ? await (await PDFDocument.create()).embedFont(standardName) : undefined;
  const decoder = new TextDecoder("windows-1252");
  for (let code = 32; code < 256; code++) {
    const char = decoder.decode(Uint8Array.of(code));
    if (/\p{Cc}/u.test(char)) continue;
    const declared = widths && code >= firstChar && code - firstChar < widths.size() ? widths.lookupMaybe(code - firstChar, PDFNumber)?.asNumber() : undefined;
    const width = declared ?? standard?.widthOfTextAtSize(char, 1000);
    if (width) alphabet.set(char, { code: String.fromCharCode(code), width, isWordSpace: code === 32 });
  }
  return alphabet;
}

interface FontInfo { postscriptName?: string; familyName?: string; hasGlyphForCodePoint(codePoint: number): boolean; "OS/2"?: { fsType: { noEmbedding?: boolean } } }

async function readFont(bytes: Uint8Array): Promise<FontInfo> {
  const { default: fontkit } = await import("@pdf-lib/fontkit");
  let font: FontInfo;
  try {
    font = fontkit.create(bytes) as unknown as FontInfo;
  } catch {
    throw new OperationError("Ce fichier de police est illisible : utilisez un fichier .ttf ou .otf.");
  }
  if (!font.postscriptName) throw new OperationError("Les collections de polices (.ttc) ne sont pas prises en charge : utilisez un fichier .ttf ou .otf.");
  return font;
}

/** The PostScript name written in a font file, to check that it is the font of the PDF. */
export async function fontNameOf(bytes: Uint8Array): Promise<string> {
  return (await readFont(bytes)).postscriptName!;
}

async function embedFonts(doc: PDFDocument, files: Uint8Array[]): Promise<CompleteFont[]> {
  if (files.length === 0) return [];
  const { default: fontkit } = await import("@pdf-lib/fontkit");
  doc.registerFontkit(fontkit);
  return Promise.all(files.map(async (bytes) => {
    const info = await readFont(bytes);
    if (info["OS/2"]?.fsType.noEmbedding) throw new OperationError(t("La licence de la police {name} interdit de l'intégrer à un PDF.", { name: info.postscriptName! }));
    // Whole features off: one code per letter, as the letters are placed one by one.
    const font = await doc.embedFont(bytes, { subset: true, customName: `ROHANA+${info.postscriptName}`, features: { liga: false, kern: false } });
    return { name: info.postscriptName!, font, has: (char) => info.hasGlyphForCodePoint(char.codePointAt(0)!) };
  }));
}
