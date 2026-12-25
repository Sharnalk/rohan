import type { PDFPage } from "pdf-lib";
import { baseName } from "../../files/detect";
import { ocrLanguageField, ocrLanguages } from "../ocr-language";
import { type FileOperation, OperationError, throwIfAborted } from "../types";
import { drawPage, openForDrawing } from "./pdf-images";
import { loadPdf, savePdf } from "./pdf-lib";

/** 72 points per inch × 3 ≈ 216 dots per inch, what Tesseract reads best. */
const SCALE = 3;

/** Adds invisible text over the words of a scan: the page looks the same, and can be searched and copied. */
export const pdfOcr: FileOperation = {
  kind: "file",
  id: "pdf-ocr",
  name: "Rendre un scan cherchable (OCR)",
  description: "Reconnaître le texte d'un PDF scanné, pour pouvoir y chercher et copier. L'aspect des pages ne change pas.",
  category: "documents",
  aliases: ["ocr pdf", "searchable pdf", "scan to searchable", "pdf cherchable", "reconnaissance de texte", "text recognition", "océriser"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  runtime: "main",
  batch: "each",
  fields: [ocrLanguageField],
  async run([file], options, { signal, progress }) {
    const { StandardFonts } = await import("pdf-lib");
    const { createOcrWorker } = await import("../../pdf/ocr");
    const doc = await loadPdf(file!, file!.name);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const pdf = await openForDrawing(file!);
    progress(undefined, "Chargement de l'OCR");
    const worker = await createOcrWorker(ocrLanguages(options));
    try {
      let words = 0;
      let pagesWithText = 0;
      for (let index = 0; index < pdf.numPages; index++) {
        throwIfAborted(signal);
        progress(index / pdf.numPages, `OCR · page ${index + 1}/${pdf.numPages}`);
        const page = await pdf.getPage(index + 1);
        // A page that already has text would get it twice.
        if ((await page.getTextContent()).items.some((item) => "str" in item && item.str.trim() !== "")) {
          pagesWithText++;
          continue;
        }
        const canvas = await drawPage(pdf, index, SCALE);
        const viewport = page.getViewport({ scale: canvas.width / page.getViewport({ scale: 1 }).width });
        const { data } = await worker.recognize(canvas, {}, { blocks: true });
        canvas.width = 0;
        const lines = (data.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines));
        for (const line of lines) {
          for (const word of line.words) {
            const baseline = (line.baseline.y0 + line.baseline.y1) / 2;
            const start = viewport.convertToPdfPoint(word.bbox.x0, baseline) as [number, number];
            const end = viewport.convertToPdfPoint(word.bbox.x1, baseline) as [number, number];
            const isWritten = await writeInvisible(doc.getPage(index), font, word.text, start, end, line.rowAttributes.rowHeight / viewport.scale);
            if (isWritten) words++;
          }
        }
      }
      if (pagesWithText === pdf.numPages) throw new OperationError("Ce PDF contient déjà du texte : on peut y chercher sans OCR.");
      if (words === 0) throw new OperationError("L'OCR n'a trouvé aucun texte dans ces pages.");
      return [{ name: `${baseName(file!.name)}-cherchable.pdf`, blob: await savePdf(doc) }];
    } finally {
      await worker.terminate();
      void pdf.loadingTask.destroy();
    }
  },
};

/** One word from `start` to `end` on its baseline, stretched to that width, whatever the rotation of the page. */
async function writeInvisible(page: PDFPage, font: import("pdf-lib").PDFFont, text: string, start: [number, number], end: [number, number], size: number): Promise<boolean> {
  const pdfLib = await import("pdf-lib");
  // Standard fonts know the Latin characters only: the others are read by mistake most of the time.
  const known = new Set(font.getCharacterSet());
  const written = [...text].filter((char) => known.has(char.codePointAt(0)!)).join("").trim();
  const width = Math.hypot(end[0] - start[0], end[1] - start[1]);
  if (written === "" || width === 0 || size <= 0) return false;
  const cos = (end[0] - start[0]) / width;
  const sin = (end[1] - start[1]) / width;
  const fontKey = page.node.newFontDictionary("RohanOcr", font.ref);
  page.pushOperators(
    pdfLib.pushGraphicsState(),
    pdfLib.beginText(),
    pdfLib.setTextRenderingMode(pdfLib.TextRenderingMode.Invisible),
    pdfLib.setFontAndSize(fontKey, size),
    pdfLib.setCharacterSqueeze((width / font.widthOfTextAtSize(written, size)) * 100),
    pdfLib.setTextMatrix(cos, sin, -sin, cos, start[0], start[1]),
    pdfLib.showText(font.encodeText(written)),
    pdfLib.endText(),
    pdfLib.popGraphicsState(),
  );
  return true;
}
