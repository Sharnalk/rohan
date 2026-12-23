import { detectBytes, MIME_TYPES } from "../../files/detect";
import { OperationError } from "../types";

/**
 * Image processing with the browser's own decoders and encoders (canvas). Decoding is done by the browser
 * off the main thread (createImageBitmap); encoding too (canvas.toBlob).
 * Re-encoding drops every metadata (EXIF, GPS…), as a side effect.
 */

export const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", avif: "image/avif" };

/** Formats the browser cannot decode but FFmpeg can (already shipped for video: no extra library). */
export const FFMPEG_IMAGES = ["tiff", "psd", "tga", "pcx", "ppm", "jp2", "dds", "qoi", "sgi"];

/** Older formats only FFmpeg writes, with the arguments each needs. Those without transparency get plain RGB. */
const FFMPEG_ENCODERS: Record<string, string[]> = {
  tiff: ["-compression_algo", "lzw"],
  bmp: ["-pix_fmt", "bgr24"],
  // A palette made for this image: the default one is coarse.
  gif: ["-filter_complex", "split[a][b];[a]palettegen[p];[b][p]paletteuse"],
  tga: ["-pix_fmt", "bgra"],
  pcx: ["-pix_fmt", "rgb24"],
  ppm: ["-pix_fmt", "rgb24"],
};
/** Of the above, the ones where transparent areas need a background, like JPEG. */
const OPAQUE = ["jpg", "bmp", "pcx", "ppm"];

/** shortcut: cancelling the job does not stop this conversion, fine for still images. */
async function convertWithFfmpeg(blob: Blob, from: string, to: string, args: string[] = []): Promise<Blob> {
  const { runFfmpeg } = await import("../media/ffmpeg");
  const run = {
    files: [new File([blob], `image.${from}`)],
    args: (inputs: string[]) => ["-i", inputs[0]!, ...args, "-frames:v", "1", `/out/image.${to}`],
  };
  const { outputs } = await runFfmpeg(run, { signal: new AbortController().signal, progress: () => {} });
  return new Blob([outputs[0]!.blob], { type: MIME_TYPES[to] });
}

export interface ImageTransform {
  /** Target format, or "same" to keep the input format when the browser can write it. */
  format: string;
  /** 1–100, for JPEG, WebP and AVIF. */
  quality: number;
  /** 0 = no limit. The image is scaled down to fit, never up. */
  maxWidth: number;
  maxHeight: number;
  /** "fit": keep the proportions inside the box; "exact": stretch to exactly maxWidth × maxHeight. */
  fit?: "fit" | "exact";
  rotate?: number;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
  /** Fill for formats without transparency (JPEG, BMP…). */
  background?: string;
}

/** Decodes any image the browser knows, SVG included (createImageBitmap cannot read SVG), and HEIC with libheif. */
export async function decodeImage(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (blob.type !== "image/svg+xml") {
    try {
      return await createImageBitmap(blob);
    } catch {
      // Fall through: HEIC (only Safari reads it natively), then <img>, which knows a few more formats in some browsers.
    }
    // The "csp" build runs without eval, which the extension forbids. Loaded only for HEIC files: libheif is large.
    // The name matters for the formats without a signature (TGA).
    const { format } = detectBytes(new Uint8Array(await blob.slice(0, 64).arrayBuffer()), blob instanceof File ? blob.name : "");
    if (FFMPEG_IMAGES.includes(format)) return createImageBitmap(await convertWithFfmpeg(blob, format, "png"));
    if (format === "heic") {
      const { heicTo } = await import("heic-to/csp");
      try {
        return await heicTo({ blob, type: "bitmap" });
      } catch {
        throw new OperationError("Ce fichier HEIC est abîmé ou utilise un codage non pris en charge.");
      }
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    // An SVG without width/height has no intrinsic size: draw it at a usable default.
    if (!image.naturalWidth) {
      image.width = 1024;
      image.height = 1024;
    }
    return image;
  } catch {
    throw new OperationError("Ce navigateur ne sait pas lire cette image.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function sizeOf(image: ImageBitmap | HTMLImageElement): { width: number; height: number } {
  return image instanceof HTMLImageElement
    ? { width: image.naturalWidth || image.width, height: image.naturalHeight || image.height }
    : { width: image.width, height: image.height };
}

/** An image drawn in a canvas, no larger than `maxSide` pixels. Set its width to 0 after use, to free the memory. */
export async function toCanvas(blob: Blob, maxSide = 0): Promise<HTMLCanvasElement> {
  const image = await decodeImage(blob);
  const source = sizeOf(image);
  const { width, height } = targetSize(source.width, source.height, { maxWidth: maxSide, maxHeight: maxSide });
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);
  if (image instanceof ImageBitmap) image.close();
  return canvas;
}

export function targetSize(width: number, height: number, options: Pick<ImageTransform, "maxWidth" | "maxHeight" | "fit">) {
  const { maxWidth, maxHeight } = options;
  if (options.fit === "exact" && maxWidth > 0 && maxHeight > 0) return { width: maxWidth, height: maxHeight };
  const scale = Math.min(1, maxWidth > 0 ? maxWidth / width : 1, maxHeight > 0 ? maxHeight / height : 1);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export async function encodeCanvas(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality / 100));
  // Browsers silently fall back to PNG for a type they cannot write (AVIF in most of them).
  if (!blob || blob.type !== type) {
    throw new OperationError(`Ce navigateur ne sait pas écrire d'images ${type.replace("image/", "").toUpperCase()}. Essayez le WebP.`);
  }
  return blob;
}

export async function transformImage(blob: Blob, sourceFormat: string, options: ImageTransform): Promise<{ blob: Blob; format: string }> {
  const format = options.format === "same" ? (IMAGE_TYPES[sourceFormat] ? sourceFormat : "png") : options.format;
  const ffmpegArgs = FFMPEG_ENCODERS[format];
  // FFmpeg starts from a PNG of the result.
  const type = ffmpegArgs ? "image/png" : IMAGE_TYPES[format];
  if (!type) throw new OperationError(`Format d'image inconnu « ${format} ».`);

  const image = await decodeImage(blob);
  const source = sizeOf(image);
  const { width, height } = targetSize(source.width, source.height, options);
  const quarterTurns = (((options.rotate ?? 0) / 90) % 4 + 4) % 4;
  const swap = quarterTurns % 2 === 1;

  const canvas = document.createElement("canvas");
  canvas.width = swap ? height : width;
  canvas.height = swap ? width : height;
  const context = canvas.getContext("2d")!;
  if (OPAQUE.includes(format)) {
    context.fillStyle = options.background ?? "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.imageSmoothingQuality = "high";
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((quarterTurns * Math.PI) / 2);
  context.scale(options.flipHorizontal ? -1 : 1, options.flipVertical ? -1 : 1);
  context.drawImage(image, -width / 2, -height / 2, width, height);
  if (image instanceof ImageBitmap) image.close();

  try {
    const encoded = await encodeCanvas(canvas, type, options.quality);
    return { blob: ffmpegArgs ? await convertWithFfmpeg(encoded, "png", format, ffmpegArgs) : encoded, format };
  } finally {
    canvas.width = 0;
  }
}
