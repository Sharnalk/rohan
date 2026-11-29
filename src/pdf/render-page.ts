import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

/** Opens a PDF file with pdf.js, for previews (thumbnails, placing a stamp). */
export async function openPdfFile(file: Blob): Promise<PDFDocumentProxy> {
  const { openPdf } = await import("./pdfjs-extract-items");
  return openPdf(await file.arrayBuffer(), new URL("pdfjs-wasm/", document.baseURI).href);
}

/** Draws a page `width` pixels wide (twice that on high-density screens) and returns it as an image URL. */
export async function renderPage(pdf: PDFDocumentProxy, pageNumber: number, width: number): Promise<{ url: string; widthPt: number; heightPt: number }> {
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: (width / base.width) * Math.min(2, window.devicePixelRatio || 1) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport }).promise;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  canvas.width = 0;
  return { url: blob ? URL.createObjectURL(blob) : "", widthPt: base.width, heightPt: base.height };
}
