import { baseName } from "../../files/detect";
import type { TextEdit } from "../../pdf/edit-text";
import { type FileOperation, type Options, stringOption } from "../types";
import { assertNotSigned } from "./pdf-lib";
import { openForDrawing } from "./pdf-images";

/** Edits travel as JSON; complete font files, added by the editor when a letter is missing, as "font:<name>" options. */
export const readEdits = (options: Options): TextEdit[] => JSON.parse(stringOption(options, "edits") || "[]") as TextEdit[];

export async function readFonts(options: Options): Promise<Uint8Array[]> {
  const files = Object.entries(options).flatMap(([key, value]) => (key.startsWith("font:") && value instanceof File ? [value] : []));
  return Promise.all(files.map(async (file) => new Uint8Array(await file.arrayBuffer())));
}

export const pdfEdit: FileOperation = {
  kind: "file",
  id: "pdf-edit",
  name: "Modifier le texte d'un PDF",
  description: "Corriger un mot, une date ou un montant directement dans le PDF, avec sa police d'origine, jamais une police ressemblante.",
  category: "documents",
  aliases: ["edit pdf", "edit pdf text", "change pdf text", "modifier pdf", "corriger pdf", "éditer pdf", "same font", "même police"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  runtime: "main",
  batch: "each",
  maxFiles: 1,
  needsEditor: true,
  fields: [],
  validate(_files, options) {
    if (readEdits(options).length === 0) return "Cliquez sur un texte de la page pour le modifier.";
  },
  async run([file], options, { progress }) {
    progress(undefined, "Modification du texte");
    const { PdfTextEditor } = await import("../../pdf/edit-text");
    const bytes = new Uint8Array(await file!.arrayBuffer());
    assertNotSigned(bytes);
    const pdf = await openForDrawing(file!);
    try {
      const editor = await PdfTextEditor.open(bytes, pdf);
      const edited = await editor.apply(readEdits(options), await readFonts(options));
      return [{ name: `${baseName(file!.name)}-modifie.pdf`, blob: new Blob([edited as Uint8Array<ArrayBuffer>], { type: "application/pdf" }) }];
    } finally {
      void pdf.loadingTask.destroy();
    }
  },
};
