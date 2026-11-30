import type { PDFDocument } from "pdf-lib";
import { OperationError } from "../types";

/** Opens a PDF with pdf-lib (loaded on first use), with a clear error for protected or damaged files. */
export async function loadPdf(file: Blob, name = "ce fichier"): Promise<PDFDocument> {
  const { PDFDocument } = await import("pdf-lib");
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    if (error instanceof Error && error.name === "EncryptedPDFError") {
      throw new OperationError(`${name} est protégé par un mot de passe : déverrouillez-le d'abord (Déverrouiller un PDF).`);
    }
    throw new OperationError(`${name} est endommagé ou n'est pas un vrai PDF.`);
  }
}

export async function savePdf(doc: PDFDocument): Promise<Blob> {
  const bytes = await doc.save();
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
}
