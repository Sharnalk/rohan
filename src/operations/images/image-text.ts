import { baseName } from "../../files/detect";
import { ocrLanguageField, ocrLanguages } from "../ocr-language";
import { type FileOperation, OperationError, throwIfAborted } from "../types";
import { READABLE } from "./image-operations";
import { toCanvas } from "./transform";

/** Tesseract misreads small letters: screenshots are enlarged up to 3 times, to about this many pixels. */
const READ_PIXELS = 9_000_000;
const MAX_ENLARGEMENT = 3;

/** How much to enlarge an image before reading it. By area, so that a long screenshot keeps its width. */
export const readingScale = (width: number, height: number) => Math.min(MAX_ENLARGEMENT, Math.sqrt(READ_PIXELS / (width * height)));

export const imageToText: FileOperation = {
  kind: "file",
  id: "image-to-text",
  name: "Image en texte (OCR)",
  description: "Récupérer le texte d'une photo, d'un scan ou d'une capture d'écran, prêt à copier. L'image reste dans votre navigateur.",
  category: "images",
  aliases: ["ocr image", "extract text from image", "copy text from image", "screenshot to text", "photo to text", "extraire texte image", "reconnaissance de texte", "text recognition"],
  inputs: READABLE,
  outputs: ["txt"],
  runtime: "main",
  batch: "each",
  fields: [ocrLanguageField],
  async run([file], options, { signal, progress }) {
    progress(undefined, "Chargement de l'OCR");
    const source = await toCanvas(file!);
    const scale = readingScale(source.width, source.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(source.width * scale);
    canvas.height = Math.round(source.height * scale);
    const context = canvas.getContext("2d")!;
    context.imageSmoothingQuality = "high";
    // Under a transparent image, or its dark letters would be on black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    source.width = 0;

    const { createOcrWorker } = await import("../../pdf/ocr");
    const worker = await createOcrWorker(ocrLanguages(options));
    try {
      throwIfAborted(signal);
      progress(undefined, "Lecture du texte");
      const { data } = await worker.recognize(canvas);
      const text = data.text.trim();
      if (text === "") throw new OperationError("Aucun texte trouvé dans cette image. Essayez une photo plus nette, prise bien droite.");
      return [{ name: `${baseName(file!.name)}.txt`, blob: new Blob([`${text}\n`], { type: "text/plain;charset=utf-8" }) }];
    } finally {
      canvas.width = 0;
      await worker.terminate();
    }
  },
};
