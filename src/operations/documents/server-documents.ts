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
  name: "Compress PDF",
  description: "Make a PDF smaller by resampling its images (Ghostscript).",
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
      label: "Quality",
      default: "ebook",
      choices: [
        { value: "screen", label: "Smallest (72 dpi images)" },
        { value: "ebook", label: "Balanced (150 dpi images)" },
        { value: "printer", label: "High (300 dpi images)" },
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
  name: "Protect PDF with a password",
  description: "Encrypt a PDF (AES-256): it opens only with the password.",
  category: "documents",
  aliases: ["encrypt pdf", "password pdf", "lock pdf", "secure pdf"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  runtime: "server",
  batch: "each",
  fields: [{ kind: "text", key: "password", label: "Password", default: "", secret: true }],
  validate(_files, options) {
    if (stringOption(options, "password").length < 4) return "Choose a password of at least 4 characters.";
  },
  async run([file], options, context) {
    const name = `${baseName(file!.name)}-protected.pdf`;
    return [await runOnServer("pdf-protect", file!, { password: stringOption(options, "password") }, context, name)];
  },
};

export const pdfUnlock: FileOperation = {
  kind: "file",
  id: "pdf-unlock",
  name: "Unlock PDF",
  description: "Remove the password of a PDF you can open.",
  category: "documents",
  aliases: ["decrypt pdf", "remove pdf password", "unprotect pdf"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  runtime: "server",
  batch: "each",
  fields: [{ kind: "text", key: "password", label: "Current password", default: "", secret: true }],
  async run([file], options, context) {
    const name = `${baseName(file!.name)}-unlocked.pdf`;
    return [await runOnServer("pdf-unlock", file!, { password: stringOption(options, "password") }, context, name)];
  },
};

export const documentConvert: FileOperation = {
  kind: "file",
  id: "document-convert",
  name: "Convert document",
  description: "Word, OpenDocument, PowerPoint and Excel files to PDF; text documents to DOCX, ODT or EPUB (LibreOffice).",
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
      label: "Convert to",
      default: "pdf",
      choices: [
        { value: "pdf", label: "PDF" },
        { value: "docx", label: "Word (.docx) — text documents" },
        { value: "odt", label: "OpenDocument (.odt) — text documents" },
        { value: "epub", label: "EPUB — text documents" },
      ],
    },
  ],
  async run([file], options, context) {
    const format = stringOption(options, "format");
    return [await runOnServer("document-convert", file!, { format }, context, `${baseName(file!.name)}.${format}`)];
  },
};
