import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { baseName } from "../../files/detect";
import { encodeCanvas, IMAGE_TYPES } from "../images/transform";
import { type FileOperation, numberOption, OperationError, type OutputFile, stringOption, throwIfAborted } from "../types";
import { parsePageRanges } from "./page-ranges";

/** Above this many pixels per page, browsers fail to allocate the canvas (about 16k × 16k in Chrome, less on phones). */
const MAX_PIXELS = 64_000_000;

/** Opens a PDF to draw its pages, with a clear error for protected or damaged files. Destroy its loadingTask after use. */
export async function openForDrawing(file: File): Promise<PDFDocumentProxy> {
  const { openPdf, UnreadablePdfError } = await import("../../pdf/pdfjs-extract-items");
  try {
    return await openPdf(await file.arrayBuffer(), new URL("pdfjs-wasm/", document.baseURI).href);
  } catch (error) {
    if (error instanceof UnreadablePdfError && error.label === "PASSWORD") {
      throw new OperationError("Ce PDF est protégé par un mot de passe : déverrouillez-le d'abord (Déverrouiller un PDF).");
    }
    if (error instanceof UnreadablePdfError) throw new OperationError("Ce fichier est endommagé ou n'est pas un vrai PDF.");
    throw error;
  }
}

/** Draws a page (index from 0) in a canvas, on white. Set its width to 0 after use, to free the memory. */
export async function drawPage(pdf: PDFDocumentProxy, index: number, scale: number): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(index + 1);
  let viewport = page.getViewport({ scale });
  // Too big for a canvas: lower the resolution of this page instead of failing.
  if (viewport.width * viewport.height > MAX_PIXELS) viewport = page.getViewport({ scale: scale * Math.sqrt(MAX_PIXELS / (viewport.width * viewport.height)) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  // JPEG has no transparency: paint the page white first, as a viewer shows it.
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, viewport }).promise;
  page.cleanup();
  return canvas;
}

/** Each page of a PDF drawn as an image, with pdf.js. */
export const pdfToImages: FileOperation = {
  kind: "file",
  id: "pdf-to-images",
  name: "PDF en images",
  description: "Transformer chaque page d'un PDF en image PNG, JPEG ou WebP, à la résolution choisie.",
  category: "documents",
  aliases: ["pdf to png", "pdf to jpg", "pdf to jpeg", "pdf to image", "pdf to webp", "pdf en png", "pdf en jpg", "convert pdf pages", "pdf screenshot"],
  inputs: ["pdf"],
  outputs: ["png", "jpg", "webp"],
  runtime: "main",
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "format",
      label: "Format",
      default: "png",
      choices: [
        { value: "png", label: "PNG" },
        { value: "jpg", label: "JPEG" },
        { value: "webp", label: "WebP" },
      ],
    },
    { kind: "number", key: "dpi", label: "Résolution", default: 150, min: 36, max: 600, step: 1, unit: "dpi", help: "150 pour l'écran, 300 pour l'impression." },
    { kind: "number", key: "quality", label: "Qualité", default: 90, min: 1, max: 100, unit: "%", help: "JPEG et WebP seulement.", visibleWhen: { format: ["jpg", "webp"] } },
    { kind: "text", key: "pages", label: "Pages", default: "", placeholder: "Toutes, ou 1-3, 5", help: "Vide : toutes les pages." },
  ],
  async run([file], options, { signal, progress }) {
    const format = stringOption(options, "format");
    const type = IMAGE_TYPES[format];
    if (!type) throw new OperationError(`Format d'image inconnu « ${format} ».`);
    const scale = numberOption(options, "dpi") / 72;
    const pdf = await openForDrawing(file!);
    try {
      const pages = parsePageRanges(stringOption(options, "pages"), pdf.numPages).flat();
      const digits = String(pdf.numPages).length;
      const name = baseName(file!.name);
      const outputs: OutputFile[] = [];
      for (const [done, index] of pages.entries()) {
        throwIfAborted(signal);
        progress(done / pages.length, `Page ${index + 1} / ${pdf.numPages}`);
        const canvas = await drawPage(pdf, index, scale);
        const blob = await encodeCanvas(canvas, type, numberOption(options, "quality"));
        canvas.width = 0;
        const suffix = pdf.numPages > 1 ? `-${String(index + 1).padStart(digits, "0")}` : "";
        outputs.push({ name: `${name}${suffix}.${format}`, blob });
      }
      return outputs;
    } finally {
      void pdf.loadingTask.destroy();
    }
  },
};
