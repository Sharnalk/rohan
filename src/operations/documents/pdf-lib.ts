import type { PDFDocument } from "pdf-lib";
import { OperationError } from "../types";

/** Opens a PDF with pdf-lib (loaded on first use), with a clear error for protected or damaged files. */
export async function loadPdf(file: Blob, name = "this file"): Promise<PDFDocument> {
  const { PDFDocument } = await import("pdf-lib");
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    if (error instanceof Error && error.name === "EncryptedPDFError") {
      throw new OperationError(`${name} is protected by a password: unlock it first (Unlock PDF).`);
    }
    throw new OperationError(`${name} is damaged or is not a real PDF.`);
  }
}

export async function savePdf(doc: PDFDocument): Promise<Blob> {
  const bytes = await doc.save();
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
}
