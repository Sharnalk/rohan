import { baseName, detectFile } from "../../files/detect";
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

/** Office formats of before 2007 (and their relatives) → the current format of the same family. */
const MODERN_FORMATS: Record<string, "docx" | "xlsx" | "pptx"> = {
  doc: "docx", docm: "docx", rtf: "docx", odt: "docx", wpd: "docx", wps: "docx", lwp: "docx", abw: "docx", sxw: "docx",
  xls: "xlsx", xlsm: "xlsx", xlsb: "xlsx", ods: "xlsx", sxc: "xlsx", dbf: "xlsx", slk: "xlsx",
  ppt: "pptx", pps: "pptx", pptm: "pptx", ppsx: "pptx", odp: "pptx", sxi: "pptx",
};

export const officeModernize: FileOperation = {
  kind: "file",
  id: "office-modernize",
  name: "Moderniser un document Office",
  description: "Convertir d'anciens documents en DOCX, XLSX ou PPTX modifiables : DOC, XLS, PPT, Works, WordPerfect, Lotus, StarOffice, dBase…",
  category: "documents",
  aliases: ["doc to docx", "xls to xlsx", "ppt to pptx", "wps to docx", "wordperfect", "works", "lotus", "dbf to excel", "old office file"],
  inputs: Object.keys(MODERN_FORMATS),
  outputs: ["docx", "xlsx", "pptx"],
  runtime: "server",
  batch: "each",
  fields: [],
  async run([file], _options, context) {
    const { format: source } = await detectFile(file!);
    const format = MODERN_FORMATS[source]!; // checkJob accepts these formats only
    return [await runOnServer("office-modernize", file!, { format }, context, `${baseName(file!.name)}.${format}`)];
  },
};

export const documentConvert: FileOperation = {
  kind: "file",
  id: "document-convert",
  name: "Convertir un document",
  description: "Word, OpenDocument, PowerPoint, Excel et formats anciens (Works, WordPerfect, Publisher, Visio…) en PDF ; documents texte en DOCX, ODT ou EPUB (LibreOffice).",
  category: "documents",
  aliases: ["docx to pdf", "word to pdf", "odt to pdf", "doc to docx", "pptx to pdf", "xlsx to pdf", "excel to pdf", "to epub", "office", "publisher to pdf", "visio to pdf"],
  inputs: [
    "docx", "doc", "odt", "rtf", "pptx", "ppt", "odp", "xlsx", "xls", "ods",
    "docm", "xlsm", "xlsb", "pptm", "pps", "ppsx", "wpd", "wps", "lwp", "abw", "sxw", "sxc", "sxi",
    "pub", "vsd", "vsdx", "dbf", "slk",
  ],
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
