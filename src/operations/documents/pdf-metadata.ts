import { baseName } from "../../files/detect";
import { booleanOption, type FileOperation, stringOption } from "../types";
import { loadPdf, savePdf } from "./pdf-lib";

/** Info dictionary keys edited by the operation, with their labels. */
export const METADATA_KEYS = ["Title", "Author", "Subject", "Keywords", "Creator", "Producer"] as const;
export type MetadataKey = (typeof METADATA_KEYS)[number];

/** Current metadata of a PDF, to pre-fill the form. Dates are shown, not edited. */
export async function readPdfMetadata(file: Blob): Promise<Record<string, string>> {
  const doc = await loadPdf(file);
  return {
    Title: doc.getTitle() ?? "",
    Author: doc.getAuthor() ?? "",
    Subject: doc.getSubject() ?? "",
    Keywords: doc.getKeywords() ?? "",
    Creator: doc.getCreator() ?? "",
    Producer: doc.getProducer() ?? "",
    Created: doc.getCreationDate()?.toISOString() ?? "",
    Modified: doc.getModificationDate()?.toISOString() ?? "",
    Pages: String(doc.getPageCount()),
  };
}

export const pdfMetadata: FileOperation = {
  kind: "file",
  id: "pdf-metadata",
  name: "Métadonnées d'un PDF",
  description: "Lire et modifier le titre, l'auteur, les mots-clés… d'un PDF, ou tout supprimer.",
  category: "documents",
  aliases: ["pdf properties", "edit pdf info", "remove pdf metadata", "pdf author", "pdf title"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  runtime: "worker",
  batch: "each",
  fields: [
    ...METADATA_KEYS.map((key) => ({ kind: "text" as const, key, label: key, default: "" })),
    { kind: "boolean", key: "removeAll", label: "Supprimer toutes les métadonnées", default: false, help: "Retire aussi les métadonnées XMP et les dates." },
  ],
  async run([file], options) {
    const { PDFDict, PDFName } = await import("pdf-lib");
    const doc = await loadPdf(file!, file!.name);
    // Setting a title creates the info dictionary if the PDF has none; it is then read from the trailer.
    doc.setTitle(doc.getTitle() ?? "");
    const info = doc.context.lookup(doc.context.trailerInfo.Info, PDFDict);

    if (booleanOption(options, "removeAll")) {
      for (const key of info.keys()) info.delete(key);
      doc.catalog.delete(PDFName.of("Metadata"));
    } else {
      for (const key of METADATA_KEYS) {
        const value = stringOption(options, key).trim();
        if (value === "") info.delete(PDFName.of(key));
        else if (key === "Keywords") doc.setKeywords(value.split(/\s*[,;]\s*/));
        else doc[`set${key}`](value);
      }
      doc.setModificationDate(new Date());
    }
    return [{ name: `${baseName(file!.name)}.pdf`, blob: await savePdf(doc) }];
  },
};
