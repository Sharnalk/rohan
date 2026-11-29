// Legacy build: same API, with the polyfills older browsers need (Chrome < 140, Safari < 18.2 lack Uint8Array.toHex).
import { getDocument, GlobalWorkerOptions, InvalidPDFException, PasswordException, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import type { TextItem } from "../core/types";

GlobalWorkerOptions.workerSrc = workerUrl;

const BOLD_FONT = /bold|semibold|black|heavy/i;
const ITALIC_FONT = /italic|oblique/i;
const INVISIBLE_CHARS = /[\u200B-\u200D\uFEFF]/g;

/** What pdf.js gives for glyphs it cannot map to a character: replacement, private use and control characters. */
const UNDECODED_CHARS = /[\uFFFD\uE000-\uF8FF\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

/** Above this share of undecoded characters, the text is unusable. */
const MAX_UNDECODED_SHARE = 0.2;

/**
 * A PDF that cannot be turned into text. `label` is the short version, for the file list.
 * `needsOcr`: the PDF has no usable text, but text recognition (src/pdf/ocr.ts) may read it.
 */
export class UnreadablePdfError extends Error {
  readonly label: string;
  readonly needsOcr: boolean;

  constructor(label: string, message: string, needsOcr = false) {
    super(message);
    this.label = label;
    this.needsOcr = needsOcr;
  }
}

/** Opens a PDF with pdf.js. `wasmUrl`: folder of the image decoders, only needed to draw the pages. */
export async function openPdf(data: ArrayBuffer, wasmUrl?: string): Promise<PDFDocumentProxy> {
  try {
    return await getDocument({ data, wasmUrl }).promise;
  } catch (error) {
    if (error instanceof PasswordException) throw new UnreadablePdfError("PASSWORD", "this PDF is protected by a password.");
    if (error instanceof InvalidPDFException) throw new UnreadablePdfError("DAMAGED", "the file is damaged or is not a real PDF.");
    throw error;
  }
}

/** Reads a PDF and returns its text items, one array per page. */
export async function extractItems(data: ArrayBuffer): Promise<TextItem[][]> {
  const pdf = await openPdf(data);
  const pages: TextItem[][] = [];

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    await page.getOperatorList();

    const items = content.items
      .filter((item) => "str" in item) // keep text items only; structure markers have no "str"
      .map((item) => {
        // A font not loaded yet (or that failed to load) has no name: bold and italic are then unknown.
        const fontName: string = page.commonObjs.has(item.fontName) ? (page.commonObjs.get(item.fontName)?.name ?? "") : "";

        return {
          text: item.str.replace(INVISIBLE_CHARS, ""),
          endsLine: item.hasEOL,
          x: item.transform[4],
          y: item.transform[5],
          width: item.width,
          fontSize: item.height,
          bold: BOLD_FONT.test(fontName),
          italic: ITALIC_FONT.test(fontName),
        };
      });

    pages.push(items);
  }

  checkText(pages);
  return pages;
}

/** Fails when the PDF has no usable text: the pages are images, or the fonts cannot be decoded. */
function checkText(pages: TextItem[][]): void {
  const text = pages
    .flat()
    .map((item) => item.text)
    .join("")
    .replace(/\s/g, "");

  if (text === "") {
    throw new UnreadablePdfError(
      "NO TEXT",
      "no text found. The pages are images (a scan, or a PDF whose text was turned into shapes): " +
        "only text recognition (OCR) can read them.",
      true,
    );
  }

  const undecoded = text.match(UNDECODED_CHARS)?.length ?? 0;
  if (undecoded / text.length > MAX_UNDECODED_SHARE) {
    throw new UnreadablePdfError(
      "UNREADABLE",
      "the text cannot be decoded: the fonts of this PDF do not say which character each glyph is. " +
        "Only text recognition (OCR) can read it.",
      true,
    );
  }
}
