import { baseName } from "../../files/detect";
import { type FileOperation, OperationError, type RunContext, stringOption } from "../types";
import type { SubjectAnswer, SubjectRequest } from "./background.worker";
import { READABLE } from "./image-operations";
import { encodeCanvas, toCanvas } from "./transform";

/** IS-Net (Apache-2.0), served by the website itself (vite.config.ts): the image is sent nowhere. */
const MODEL_FILE = "models/isnet-general-use-q8.onnx";
/** Side of the square picture the model reads. */
const SIZE = 1024;
/** Below this share of the image, what was found is noise. */
const MIN_SUBJECT = 0.002;

export const imageRemoveBackground: FileOperation = {
  kind: "file",
  id: "image-remove-background",
  name: "Supprimer l'arrière-plan d'une image",
  description: "Détourer une personne, un objet ou un animal, sur fond transparent ou blanc. L'image reste dans votre navigateur.",
  category: "images",
  aliases: ["remove background", "background remover", "transparent background", "cut out", "remove bg", "détourer", "fond transparent", "fond blanc", "enlever le fond"],
  inputs: READABLE,
  outputs: ["png"],
  runtime: "main",
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "background",
      label: "Nouveau fond",
      default: "transparent",
      choices: [{ value: "transparent", label: "Transparent" }, { value: "white", label: "Blanc" }],
      help: "Environ 60 Mo à télécharger la première fois, puis 10 à 40 secondes par image selon l'ordinateur.",
    },
  ],
  async run([file], options, { signal, progress }) {
    const canvas = await toCanvas(file!);
    progress(undefined, "Téléchargement du modèle");
    const mask = await findSubject(toModelInput(canvas), signal, progress);
    if (mask.reduce((sum, value) => sum + value, 0) < mask.length * MIN_SUBJECT) {
      throw new OperationError("Aucun sujet ne se détache de cette image. Essayez une photo où il est plus grand ou plus net.");
    }

    const maskCanvas = document.createElement("canvas");
    maskCanvas.width = maskCanvas.height = SIZE;
    const image = new ImageData(SIZE, SIZE);
    mask.forEach((value, index) => (image.data[index * 4 + 3] = opacity(value) * 255));
    maskCanvas.getContext("2d")!.putImageData(image, 0, 0);

    const context = canvas.getContext("2d")!;
    context.imageSmoothingQuality = "high";
    // Keeps the pixels where the mask is, then paints behind them.
    context.globalCompositeOperation = "destination-in";
    context.drawImage(maskCanvas, 0, 0, canvas.width, canvas.height);
    if (stringOption(options, "background") === "white") {
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    const blob = await encodeCanvas(canvas, "image/png", 100);
    canvas.width = 0;
    return [{ name: `${baseName(file!.name)}-detoure.png`, blob }];
  },
};

/** The model is rarely 100 % sure: a solid subject must not come out see-through, nor the background as a veil. Hair stays soft. */
const opacity = (certainty: number) => Math.min(1, Math.max(0, (certainty - 0.1) / 0.6));

/** The picture squeezed into the model's square: every red, then every green, then every blue, from -0.5 to 0.5. */
function toModelInput(canvas: HTMLCanvasElement): Float32Array<ArrayBuffer> {
  const square = document.createElement("canvas");
  square.width = square.height = SIZE;
  const context = square.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  // Transparent areas would read as black.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, SIZE, SIZE);
  context.drawImage(canvas, 0, 0, SIZE, SIZE);
  const { data } = context.getImageData(0, 0, SIZE, SIZE);
  const count = SIZE * SIZE;
  const pixels = new Float32Array(3 * count);
  for (let index = 0; index < count; index++) {
    for (let channel = 0; channel < 3; channel++) pixels[channel * count + index] = data[index * 4 + channel]! / 255 - 0.5;
  }
  return pixels;
}

/** How much each pixel belongs to the subject, from 0 to 1. */
function findSubject(pixels: Float32Array<ArrayBuffer>, signal: AbortSignal, progress: RunContext["progress"]): Promise<Float32Array> {
  const worker = new Worker(new URL("./background.worker.ts", import.meta.url), { type: "module" });
  return new Promise<Float32Array>((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")), { once: true });
    worker.onerror = (event) => reject(new Error(event.message));
    worker.onmessage = ({ data }: MessageEvent<SubjectAnswer>) => {
      if ("downloaded" in data) progress(data.downloaded, "Téléchargement du modèle");
      else if ("searching" in data) progress(undefined, "Recherche du sujet");
      else if ("mask" in data) resolve(data.mask);
      else if ("missingModel" in data) reject(new OperationError("Le modèle de détourage n'est pas installé sur ce site."));
      else reject(new Error(data.error));
    };
    const request: SubjectRequest = { modelUrl: new URL(MODEL_FILE, document.baseURI).href, pixels, size: SIZE };
    worker.postMessage(request, [pixels.buffer]);
  }).finally(() => worker.terminate());
}
