import type { TextItem } from "../core/types";
import { openPdf, UnreadablePdfError } from "./pdfjs-extract-items";

/*
 * Text recognition (OCR): reads the text of a PDF from the picture of its pages.
 *
 * Used when a PDF has no usable text (UnreadablePdfError.needsOcr): a scan, a PDF whose text was turned
 * into shapes by a compressor, or fonts that do not say which character each glyph is.
 *
 * How it works, page by page:
 * 1. pdf.js draws the page into a canvas, OCR_SCALE times bigger than its size in points:
 *    Tesseract reads small text badly, it wants about 200 to 300 dots per inch.
 * 2. Tesseract (an open source OCR engine, compiled to WebAssembly by Tesseract.js) finds the lines of text
 *    in that picture, with their position and height. It runs in a worker, inside the browser:
 *    the PDF is never sent anywhere. Its files are served by the website itself (copied by vite.config.ts):
 *    the engine (about 4 MB) and the French and English models, downloaded once then kept by the browser.
 * 3. Each line becomes a TextItem, like the text that pdf.js reads directly from a PDF, so the rest of the
 *    pipeline (lines, then blocks, then text or Markdown) does not change. The height of the line stands
 *    for the font size, which is enough to find the headings.
 *
 * It is slow (a few seconds per page) and can misread words: it only runs when the user asks for it.
 */

/** 72 points per inch × 3 ≈ 216 dots per inch. */
const OCR_SCALE = 3;

/** Both models are loaded: Tesseract uses, for each word, the language that fits best. */
const LANGUAGES = ["fra", "eng"];

/** Where the website serves the files of Tesseract.js and the image decoders of pdf.js (see vite.config.ts). */
const TESSERACT_FILES = new URL("tesseract/", document.baseURI).href;
const PDFJS_WASM_FILES = new URL("pdfjs-wasm/", document.baseURI).href;

/** Starts Tesseract with its models. Loaded only when needed: most PDFs never need it, and it is big. Terminate it after use. */
export async function createOcrWorker(): Promise<import("tesseract.js").Worker> {
  const { default: Tesseract } = await import("tesseract.js");
  return Tesseract.createWorker(LANGUAGES, Tesseract.OEM.LSTM_ONLY, {
    workerPath: `${TESSERACT_FILES}worker.min.js`,
    corePath: TESSERACT_FILES,
    langPath: TESSERACT_FILES,
  });
}

/** Reads the text of every page with OCR. `onPage` is called before each page, to show the progress. */
export async function recognizeItems(
  data: ArrayBuffer,
  onPage: (page: number, pageCount: number) => void,
): Promise<TextItem[][]> {
  const worker = await createOcrWorker();

  try {
    const pdf = await openPdf(data, PDFJS_WASM_FILES);
    const pages: TextItem[][] = [];

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      onPage(pageNumber, pdf.numPages);

      // 1. Draw the page.
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: OCR_SCALE });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;

      // 2. Recognize its lines. "blocks" asks for the layout (blocks, paragraphs, lines) with positions.
      const { data: result } = await worker.recognize(canvas, {}, { blocks: true });
      const lines = (result.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines));

      // 3. One TextItem per line, back in points, with y growing upwards as in a PDF (canvas y grows downwards).
      pages.push(
        lines
          .filter((line) => line.text.trim() !== "")
          .map((line) => ({
            text: line.text.trim(),
            endsLine: true,
            x: line.bbox.x0 / OCR_SCALE,
            y: (canvas.height - (line.baseline.y0 + line.baseline.y1) / 2) / OCR_SCALE,
            width: (line.bbox.x1 - line.bbox.x0) / OCR_SCALE,
            fontSize: line.rowAttributes.rowHeight / OCR_SCALE,
            bold: false, // OCR does not tell
            italic: false,
          })),
      );

      // Free the memory of the picture before the next page.
      canvas.width = 0;
    }

    if (pages.every((items) => items.length === 0)) {
      throw new UnreadablePdfError("NO TEXT", "text recognition (OCR) found no text either.");
    }
    return pages;
  } finally {
    await worker.terminate();
  }
}
