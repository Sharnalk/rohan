import { convertPages } from "../../core/convert-pages";
import { baseName } from "../../files/detect";
import { type FileOperation, OperationError, stringOption, throwIfAborted } from "../types";

const EXTENSIONS = { text: "txt", markdown: "md", html: "html" } as const;
const TYPES = { text: "text/plain", markdown: "text/markdown", html: "text/html" } as const;
type Format = keyof typeof EXTENSIONS;

/** The original rohan converter, as an operation. OCR is the fallback for PDFs without usable text. */
export const pdfToText: FileOperation = {
  kind: "file",
  id: "pdf-to-text",
  name: "PDF to text",
  description: "Extract the text of a PDF as plain text, Markdown or HTML. Headings and lists are detected. Scans are read with OCR.",
  category: "documents",
  aliases: ["pdf to txt", "pdf to markdown", "pdf to md", "pdf to html", "extract text", "ocr", "scan to text", "copy pdf text"],
  inputs: ["pdf"],
  outputs: ["txt", "md", "html"],
  runtime: "main",
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "format",
      label: "Output",
      default: "markdown",
      choices: [
        { value: "markdown", label: "Markdown (.md)" },
        { value: "text", label: "Plain text (.txt)" },
        { value: "html", label: "HTML (.html)" },
      ],
    },
    {
      kind: "select",
      key: "ocr",
      label: "Text recognition (OCR)",
      default: "auto",
      choices: [
        { value: "auto", label: "When the PDF has no text" },
        { value: "always", label: "Always" },
        { value: "never", label: "Never" },
      ],
      help: "OCR reads scans from the picture of their pages, in your browser (French and English). A few seconds per page.",
    },
  ],
  async run([file], options, { signal, progress }) {
    const format = stringOption(options, "format") as Format;
    if (!(format in EXTENSIONS)) throw new OperationError("Unknown output format.");
    const ocr = stringOption(options, "ocr");
    const { extractItems, UnreadablePdfError } = await import("../../pdf/pdfjs-extract-items");

    let pages;
    let viaOcr = ocr === "always";
    if (!viaOcr) {
      progress(undefined, "Reading the text");
      try {
        pages = await extractItems(await file!.arrayBuffer());
      } catch (error) {
        if (!(error instanceof UnreadablePdfError)) throw error;
        if (!error.needsOcr || ocr === "never") throw new OperationError(error.message);
        viaOcr = true;
      }
    }
    if (viaOcr) {
      throwIfAborted(signal);
      progress(0, "Loading OCR");
      const { recognizeItems } = await import("../../pdf/ocr");
      // pdf.js takes ownership of the buffer it reads: the OCR gets a fresh copy.
      pages = await recognizeItems(await file!.arrayBuffer(), (page, count) => {
        throwIfAborted(signal);
        progress((page - 1) / count, `OCR · page ${page}/${count}`);
      });
    }

    const name = baseName(file!.name);
    const content = convertPages(pages!, name)[format];
    return [{ name: `${name}.${EXTENSIONS[format]}`, blob: new Blob([content], { type: `${TYPES[format]};charset=utf-8` }) }];
  },
};
