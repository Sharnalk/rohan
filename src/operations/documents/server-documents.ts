import { baseName } from "../../files/detect";
import { runOnServer } from "../../server/client";
import { type FileOperation, stringOption } from "../types";

/**
 * Document operations that need native engines (Ghostscript, qpdf, LibreOffice): they run on the
 * self-hosted rohan server (server/), which checks the options again.
 */

export const pdfCompress: FileOperation = {
  kind: "file",
  id: "pdf-compress",
  name: "Compresser un PDF",
  description: "Alléger un PDF en réduisant la résolution de ses images (Ghostscript).",
  category: "documents",
  aliases: ["reduce pdf size", "shrink pdf", "optimize pdf", "smaller pdf"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  runtime: "server",
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "preset",
      label: "Qualité",
      default: "ebook",
      choices: [
        { value: "screen", label: "La plus légère (images 72 dpi)" },
        { value: "ebook", label: "Équilibrée (images 150 dpi)" },
        { value: "printer", label: "Haute (images 300 dpi)" },
      ],
    },
  ],
  async run([file], options, context) {
    const name = `${baseName(file!.name)}-compressed.pdf`;
    return [await runOnServer("pdf-compress", file!, { preset: stringOption(options, "preset") }, context, name)];
  },
};

export const pdfProtect: FileOperation = {
  kind: "file",
  id: "pdf-protect",
  name: "Protéger un PDF par mot de passe",
  description: "Chiffrer un PDF (AES-256) : il ne s'ouvre qu'avec le mot de passe.",
  category: "documents",
  aliases: ["encrypt pdf", "password pdf", "lock pdf", "secure pdf"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  runtime: "server",
  batch: "each",
  fields: [{ kind: "text", key: "password", label: "Mot de passe", default: "", secret: true }],
  validate(_files, options) {
    if (stringOption(options, "password").length < 4) return "Choisissez un mot de passe d'au moins 4 caractères.";
  },
  async run([file], options, context) {
    const name = `${baseName(file!.name)}-protected.pdf`;
    return [await runOnServer("pdf-protect", file!, { password: stringOption(options, "password") }, context, name)];
  },
};

export const pdfUnlock: FileOperation = {
  kind: "file",
  id: "pdf-unlock",
  name: "Déverrouiller un PDF",
  description: "Retirer le mot de passe d'un PDF que vous pouvez ouvrir.",
  category: "documents",
  aliases: ["decrypt pdf", "remove pdf password", "unprotect pdf"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  runtime: "server",
  batch: "each",
  fields: [{ kind: "text", key: "password", label: "Mot de passe actuel", default: "", secret: true }],
  async run([file], options, context) {
    const name = `${baseName(file!.name)}-unlocked.pdf`;
    return [await runOnServer("pdf-unlock", file!, { password: stringOption(options, "password") }, context, name)];
  },
};

export const documentConvert: FileOperation = {
  kind: "file",
  id: "document-convert",
  name: "Convertir un document",
  description: "Word, OpenDocument, PowerPoint et Excel en PDF ; documents texte en DOCX, ODT ou EPUB (LibreOffice).",
  category: "documents",
  aliases: ["docx to pdf", "word to pdf", "odt to pdf", "doc to docx", "pptx to pdf", "xlsx to pdf", "excel to pdf", "to epub", "office"],
  inputs: ["docx", "doc", "odt", "rtf", "pptx", "ppt", "odp", "xlsx", "xls", "ods"],
  outputs: ["pdf", "docx", "odt", "epub"],
  runtime: "server",
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "format",
      label: "Convertir en",
      default: "pdf",
      choices: [
        { value: "pdf", label: "PDF" },
        { value: "docx", label: "Word (.docx) — documents texte" },
        { value: "odt", label: "OpenDocument (.odt) — documents texte" },
        { value: "epub", label: "EPUB — documents texte" },
      ],
    },
  ],
  async run([file], options, context) {
    const format = stringOption(options, "format");
    return [await runOnServer("document-convert", file!, { format }, context, `${baseName(file!.name)}.${format}`)];
  },
};
