import { baseName, detectFile } from "../../files/detect";
import { booleanOption, type Field, fileOption, type FileOperation, numberOption, OperationError, type Options, stringOption } from "../types";
import { readZones, type Zone } from "../zones";
import { READABLE } from "./image-operations";
import { encodeCanvas, IMAGE_TYPES, toCanvas } from "./transform";

/** Changes the picture of a canvas. The live preview runs the same function on a smaller canvas. */
export type Retouch = (canvas: HTMLCanvasElement, options: Options) => void | Promise<void>;

/** One image → the same image retouched, in its own format (PNG when the browser cannot write it). */
function retouchOperation(
  base: Pick<FileOperation, "id" | "name" | "description" | "aliases" | "fields"> & Partial<FileOperation>,
  suffix: string,
  retouch: Retouch,
): FileOperation {
  return {
    kind: "file",
    category: "images",
    inputs: READABLE,
    outputs: ["png", "jpg", "webp", "avif"],
    runtime: "main",
    batch: "each",
    ...base,
    async run([file], options) {
      const { format: source } = await detectFile(file!);
      const format = IMAGE_TYPES[source] ? source : "png";
      const canvas = await toCanvas(file!);
      try {
        await retouch(canvas, options);
        return [{ name: `${baseName(file!.name)}-${suffix}.${format}`, blob: await encodeCanvas(canvas, IMAGE_TYPES[format]!, 92) }];
      } finally {
        canvas.width = 0;
      }
    },
  };
}

/** The zone in whole pixels, at least one, inside the picture. */
export function cropBox(zone: Zone, width: number, height: number) {
  const x = Math.min(width - 1, Math.round(zone.x * width));
  const y = Math.min(height - 1, Math.round(zone.y * height));
  return { x, y, width: Math.max(1, Math.min(width - x, Math.round(zone.width * width))), height: Math.max(1, Math.min(height - y, Math.round(zone.height * height))) };
}

export const imageCrop = retouchOperation(
  {
    id: "image-crop",
    name: "Recadrer une image",
    description: "Garder seulement une partie d'une photo ou d'une capture d'écran, dessinée à la souris ou au doigt.",
    aliases: ["crop image", "cut image", "trim image", "crop photo", "rogner", "couper image", "découper photo"],
    maxFiles: 1,
    needsEditor: true,
    fields: [],
    validate(_files, options) {
      if (readZones(options).length === 0) return "Dessinez la partie à garder.";
    },
  },
  "recadre",
  (canvas, options) => {
    const { x, y, width, height } = cropBox(readZones(options)[0]!, canvas.width, canvas.height);
    const context = canvas.getContext("2d")!;
    const kept = context.getImageData(x, y, width, height);
    // Resizing a canvas empties it.
    canvas.width = width;
    canvas.height = height;
    context.putImageData(kept, 0, 0);
  },
);

const percentField = (key: string, label: string): Field => ({ kind: "number", key, label, default: 100, min: 0, max: 200, unit: "%", slider: true });

/** The settings as numbers around 1 (1 = unchanged). */
interface Adjustment { brightness: number; contrast: number; saturation: number }

/** Changes the pixels in place, like the CSS filters of the same names. By hand: Safari has no filters on a canvas. */
export function adjustPixels(data: Uint8ClampedArray, { brightness, contrast, saturation }: Adjustment): void {
  // Light and contrast give the same result for every pixel of the same value: computed once.
  const curve = Uint8ClampedArray.from({ length: 256 }, (_, value) => (Math.min(255, value * brightness) - 127.5) * contrast + 127.5);
  for (let index = 0; index < data.length; index += 4) {
    const red = curve[data[index]!]!;
    const green = curve[data[index + 1]!]!;
    const blue = curve[data[index + 2]!]!;
    // How light the eye sees the colour: what is left without any saturation.
    const grey = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    data[index] = grey + (red - grey) * saturation;
    data[index + 1] = grey + (green - grey) * saturation;
    data[index + 2] = grey + (blue - grey) * saturation;
  }
}

export const adjust: Retouch = (canvas, options) => {
  const context = canvas.getContext("2d")!;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  adjustPixels(image.data, {
    brightness: numberOption(options, "brightness") / 100,
    contrast: numberOption(options, "contrast") / 100,
    saturation: booleanOption(options, "blackAndWhite") ? 0 : numberOption(options, "saturation") / 100,
  });
  context.putImageData(image, 0, 0);
};

export const imageAdjust = retouchOperation(
  {
    id: "image-adjust",
    name: "Retoucher une image",
    description: "Régler la luminosité, le contraste et les couleurs d'une photo, ou la passer en noir et blanc.",
    aliases: ["brightness", "contrast", "saturation", "black and white", "grayscale", "image filter", "luminosité", "contraste", "noir et blanc", "niveaux de gris", "éclaircir photo"],
    fields: [
      percentField("brightness", "Luminosité"),
      percentField("contrast", "Contraste"),
      { ...percentField("saturation", "Saturation"), visibleWhen: { blackAndWhite: "false" } },
      { kind: "boolean", key: "blackAndWhite", label: "Noir et blanc", default: false },
    ],
  },
  "retouche",
  adjust,
);

/** The text or the logo, drawn once in its own canvas, `width` pixels wide. */
async function drawMark(options: Options, width: number): Promise<HTMLCanvasElement> {
  const logo = fileOption(options, "logo");
  const source = options.kind === "logo" ? await toCanvas(logo!) : undefined;
  const mark = document.createElement("canvas");
  const context = mark.getContext("2d")!;
  mark.width = Math.max(1, Math.round(width));
  if (source) {
    mark.height = Math.max(1, Math.round((mark.width * source.height) / source.width));
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, mark.width, mark.height);
    return mark;
  }
  const text = stringOption(options, "text").trim();
  const font = (size: number) => `600 ${size}px "Geist Variable", system-ui, sans-serif`;
  context.font = font(100);
  const size = (100 * mark.width * 0.96) / context.measureText(text).width;
  mark.height = Math.ceil(size * 1.4);
  // Resizing the canvas reset its settings.
  context.font = font(size);
  context.textAlign = "center";
  context.textBaseline = "middle";
  // A thin outline of the opposite colour: readable on light and dark parts.
  const isWhite = options.color !== "black";
  context.strokeStyle = isWhite ? "rgb(0 0 0 / 45%)" : "rgb(255 255 255 / 45%)";
  context.lineWidth = size / 20;
  context.lineJoin = "round";
  context.fillStyle = isWhite ? "#fff" : "#000";
  context.strokeText(text, mark.width / 2, mark.height / 2);
  context.fillText(text, mark.width / 2, mark.height / 2);
  return mark;
}

/** Nothing to draw yet: the preview runs before the settings are complete. */
const isMarkMissing = (options: Options) => (options.kind === "logo" ? !fileOption(options, "logo") : stringOption(options, "text").trim() === "");

export const watermark: Retouch = async (canvas, options) => {
  if (isMarkMissing(options)) return;
  const size = numberOption(options, "size");
  const opacity = numberOption(options, "opacity");
  if (size < 1 || size > 100 || opacity < 1 || opacity > 100) throw new OperationError("La taille et l'opacité vont de 1 à 100 %.");
  const mark = await drawMark(options, (canvas.width * size) / 100);
  const context = canvas.getContext("2d")!;
  context.save();
  context.globalAlpha = opacity / 100;
  const position = stringOption(options, "position");
  if (position === "tile") {
    const radius = Math.hypot(canvas.width, canvas.height) / 2;
    const stepX = mark.width * 1.4;
    const stepY = mark.height + mark.width * 0.4;
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate(-Math.PI / 6);
    for (let y = -Math.ceil(radius / stepY) * stepY; y < radius; y += stepY) {
      for (let x = -Math.ceil(radius / stepX) * stepX; x < radius; x += stepX) context.drawImage(mark, x, y);
    }
  } else {
    const margin = Math.min(canvas.width, canvas.height) * 0.03;
    const [right, bottom] = [canvas.width - mark.width - margin, canvas.height - mark.height - margin];
    const x = position === "center" ? (canvas.width - mark.width) / 2 : position.endsWith("left") ? margin : right;
    const y = position === "center" ? (canvas.height - mark.height) / 2 : position.startsWith("top") ? margin : bottom;
    context.drawImage(mark, x, y);
  }
  context.restore();
  mark.width = 0;
};

export const imageWatermark = retouchOperation(
  {
    id: "image-watermark",
    name: "Ajouter un filigrane à une image",
    description: "Poser un texte ou un logo sur une ou plusieurs photos, dans un coin, au centre ou répété partout.",
    aliases: ["watermark image", "add watermark", "add logo to photo", "copyright photo", "filigrane photo", "ajouter logo", "signer photo", "protéger photo"],
    fields: [
      { kind: "select", key: "kind", label: "Filigrane", default: "text", choices: [{ value: "text", label: "Un texte" }, { value: "logo", label: "Un logo" }] },
      { kind: "text", key: "text", label: "Texte", default: "", placeholder: "© 2026", visibleWhen: { kind: "text" } },
      { kind: "file", key: "logo", label: "Logo", accept: "image/*", help: "De préférence un PNG ou un SVG à fond transparent.", visibleWhen: { kind: "logo" } },
      {
        kind: "select",
        key: "position",
        label: "Position",
        default: "bottom-right",
        choices: [
          { value: "bottom-right", label: "En bas à droite" },
          { value: "bottom-left", label: "En bas à gauche" },
          { value: "top-right", label: "En haut à droite" },
          { value: "top-left", label: "En haut à gauche" },
          { value: "center", label: "Au centre" },
          { value: "tile", label: "Répété partout" },
        ],
      },
      { kind: "select", key: "color", label: "Couleur", default: "white", choices: [{ value: "white", label: "Blanc" }, { value: "black", label: "Noir" }], visibleWhen: { kind: "text" } },
      { kind: "number", key: "size", label: "Largeur du filigrane", default: 25, min: 1, max: 100, unit: "% de l'image", slider: true },
      { kind: "number", key: "opacity", label: "Opacité", default: 60, min: 1, max: 100, unit: "%", slider: true },
    ],
    validate(_files, options) {
      if (isMarkMissing(options)) return options.kind === "logo" ? "Choisissez un logo." : "Saisissez le texte du filigrane.";
    },
  },
  "filigrane",
  watermark,
);
