import { convertPages } from "../../core/convert-pages";
import { baseName } from "../../files/detect";
import { ocrLanguageField, ocrLanguages } from "../ocr-language";
import { type FileOperation, OperationError, stringOption, throwIfAborted } from "../types";

const EXTENSIONS = { text: "txt", markdown: "md", html: "html" } as const;
const TYPES = { text: "text/plain", markdown: "text/markdown", html: "text/html" } as const;
type Format = keyof typeof EXTENSIONS;

/** The original rohan converter, as an operation. OCR is the fallback for PDFs without usable text. */
/** The reasons pdf.js gives (in English, shared with the extension), as the website says them. */
const READ_ERRORS: Record<string, string> = {
  PASSWORD: "Ce PDF est protégé par un mot de passe : déverrouillez-le d'abord (Déverrouiller un PDF).",
  DAMAGED: "Ce fichier est endommagé ou n'est pas un vrai PDF.",
  "NO TEXT": "Aucun texte trouvé : les pages sont des images (un scan). Seule la reconnaissance de texte (OCR) peut les lire.",
  UNREADABLE: "Le texte de ce PDF ne peut pas être décodé. Seule la reconnaissance de texte (OCR) peut le lire.",
};

export const pdfToText: FileOperation = {
  kind: "file",
  id: "pdf-to-text",
  name: "PDF en texte",
  description: "Extraire le texte d'un PDF en texte brut, Markdown ou HTML. Titres et listes sont détectés. Les scans sont lus par OCR.",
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
      label: "Résultat",
      default: "markdown",
      choices: [
        { value: "markdown", label: "Markdown (.md)" },
        { value: "text", label: "Texte brut (.txt)" },
        { value: "html", label: "HTML (.html)" },
      ],
    },
    {
      kind: "select",
      key: "ocr",
      label: "Reconnaissance de texte (OCR)",
      default: "auto",
      choices: [
        { value: "auto", label: "Quand le PDF n'a pas de texte" },
        { value: "always", label: "Toujours" },
        { value: "never", label: "Jamais" },
      ],
      help: "L'OCR lit les scans à partir de l'image de leurs pages, dans votre navigateur. Quelques secondes par page.",
    },
    { ...ocrLanguageField, visibleWhen: { ocr: ["auto", "always"] } },
  ],
  async run([file], options, { signal, progress }) {
    const format = stringOption(options, "format") as Format;
    if (!(format in EXTENSIONS)) throw new OperationError("Format de résultat inconnu.");
    const ocr = stringOption(options, "ocr");
    const { extractItems, UnreadablePdfError } = await import("../../pdf/pdfjs-extract-items");

    let pages;
    let viaOcr = ocr === "always";
    if (!viaOcr) {
      progress(undefined, "Lecture du texte");
      try {
        pages = await extractItems(await file!.arrayBuffer());
      } catch (error) {
        if (!(error instanceof UnreadablePdfError)) throw error;
        if (!error.needsOcr || ocr === "never") throw new OperationError(READ_ERRORS[error.label] ?? error.message);
        viaOcr = true;
      }
    }
    if (viaOcr) {
      throwIfAborted(signal);
      progress(0, "Chargement de l'OCR");
      const { recognizeItems } = await import("../../pdf/ocr");
      // pdf.js takes ownership of the buffer it reads: the OCR gets a fresh copy.
      pages = await recognizeItems(await file!.arrayBuffer(), ocrLanguages(options), (page, count) => {
        throwIfAborted(signal);
        progress((page - 1) / count, `OCR · page ${page}/${count}`);
      });
    }

    const name = baseName(file!.name);
    const content = convertPages(pages!, name)[format];
    return [{ name: `${name}.${EXTENSIONS[format]}`, blob: new Blob([content], { type: `${TYPES[format]};charset=utf-8` }) }];
  },
};
