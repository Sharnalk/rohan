import { baseName, detectFile } from "../../files/detect";
import { type FileOperation, OperationError, stringOption } from "../types";
import { readZones, toPixels } from "../zones";
import { READABLE } from "./image-operations";
import { encodeCanvas, IMAGE_TYPES, toCanvas } from "./transform";

/** A hidden zone keeps this many blocks along its short side: too few to recognise a face or read a word. */
const BLOCKS = 3;

export const imageBlur: FileOperation = {
  kind: "file",
  id: "image-blur",
  name: "Flouter une zone d'image",
  description: "Cacher un visage, une plaque ou un nom sur une photo ou une capture d'écran : flou, pixels ou rectangle noir.",
  category: "images",
  aliases: ["blur image", "blur face", "pixelate", "censor image", "flouter visage", "flouter photo", "masquer", "hide license plate", "anonymize photo"],
  inputs: READABLE,
  outputs: ["png", "jpg", "webp", "avif"],
  runtime: "main",
  batch: "each",
  maxFiles: 1,
  needsEditor: true,
  fields: [
    {
      kind: "select",
      key: "mode",
      label: "Effet",
      default: "blur",
      choices: [
        { value: "blur", label: "Flou" },
        { value: "pixelate", label: "Pixels" },
        { value: "black", label: "Rectangle noir" },
      ],
      help: "Pour un texte ou un numéro, prenez le rectangle noir : un flou laisse parfois deviner ce qu'il cache.",
    },
  ],
  validate(_files, options) {
    if (readZones(options).length === 0) return "Dessinez au moins une zone à cacher.";
  },
  async run([file], options) {
    const { format: source } = await detectFile(file!);
    const format = IMAGE_TYPES[source] ? source : "png";
    const mode = stringOption(options, "mode");
    if (!["blur", "pixelate", "black"].includes(mode)) throw new OperationError("Effet inconnu.");
    const canvas = await toCanvas(file!);
    const context = canvas.getContext("2d")!;
    const small = document.createElement("canvas");
    for (const zone of readZones(options)) {
      const { x, y, width, height } = toPixels(zone, canvas.width, canvas.height);
      if (mode === "black") {
        context.fillStyle = "#000";
        context.fillRect(x, y, width, height);
        continue;
      }
      // Shrunk to a few blocks, then stretched back: the detail is gone from the pixels, not just softened.
      const block = Math.max(1, Math.min(width, height) / BLOCKS);
      small.width = Math.max(1, Math.round(width / block));
      small.height = Math.max(1, Math.round(height / block));
      const smallContext = small.getContext("2d")!;
      smallContext.imageSmoothingQuality = "high";
      smallContext.drawImage(canvas, x, y, width, height, 0, 0, small.width, small.height);
      context.imageSmoothingEnabled = mode === "blur";
      context.imageSmoothingQuality = "high";
      context.clearRect(x, y, width, height);
      context.drawImage(small, 0, 0, small.width, small.height, x, y, width, height);
    }
    const blob = await encodeCanvas(canvas, IMAGE_TYPES[format]!, 92);
    canvas.width = 0;
    return [{ name: `${baseName(file!.name)}-floute.${format}`, blob }];
  },
};
