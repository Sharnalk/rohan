import { baseName, detectFile } from "../../files/detect";
import { booleanOption, type Field, type FileOperation, numberOption, OperationError, type Options, stringOption } from "../types";
import { writeIco } from "./ico";
import { stripJpegMetadata, stripPngMetadata } from "./metadata";
import { decodeImage, encodeCanvas, FFMPEG_IMAGES, transformImage, type ImageTransform } from "./transform";

/** Formats the browsers decode, plus HEIC and those FFmpeg reads (decodeImage). */
export const READABLE = ["png", "jpg", "webp", "avif", "heic", "gif", "bmp", "svg", "ico", ...FFMPEG_IMAGES];

const formatField = (withSame: boolean, fallback: string): Field => ({
  kind: "select",
  key: "format",
  label: "Format",
  default: withSame ? "same" : fallback,
  choices: [
    ...(withSame ? [{ value: "same", label: "Comme l'original" }] : []),
    { value: "webp", label: "WebP" },
    { value: "jpg", label: "JPEG" },
    { value: "png", label: "PNG" },
    { value: "avif", label: "AVIF (Chrome seulement)" },
    ...(withSame ? [] : OLDER_CHOICES),
  ],
});

/** Offered by the converter only. */
const OLDER_CHOICES = [
  { value: "tiff", label: "TIFF (impression, archives)" },
  { value: "gif", label: "GIF (256 couleurs)" },
  { value: "bmp", label: "BMP (Windows)" },
  { value: "tga", label: "TGA (jeux, 3D)" },
  { value: "pcx", label: "PCX (DOS)" },
  { value: "ppm", label: "PPM (Unix)" },
];

const qualityField = (value: number): Field => ({
  kind: "number", key: "quality", label: "Qualité", default: value, min: 1, max: 100, unit: "%", help: "JPEG, WebP et AVIF seulement. Le PNG est sans perte.",
});

/** One input file → one image, through transformImage with the options of the operation. */
function imageOperation(
  base: Omit<FileOperation, "kind" | "category" | "runtime" | "batch" | "run" | "inputs" | "outputs"> & { outputs?: string[] },
  toTransform: (options: Options) => ImageTransform,
): FileOperation {
  return {
    outputs: ["png", "jpg", "webp", "avif"],
    ...base,
    kind: "file",
    category: "images",
    inputs: READABLE,
    runtime: "main",
    batch: "each",
    async run([file], options) {
      const { format: source } = await detectFile(file!);
      const result = await transformImage(file!, source, toTransform(options));
      return [{ name: `${baseName(file!.name)}.${result.format}`, blob: result.blob }];
    },
  };
}

const read = (options: Options): ImageTransform => ({
  format: stringOption(options, "format"),
  quality: numberOption(options, "quality"),
  maxWidth: options.maxWidth === undefined ? 0 : numberOption(options, "maxWidth"),
  maxHeight: options.maxHeight === undefined ? 0 : numberOption(options, "maxHeight"),
  fit: stringOption(options, "fit") === "exact" ? "exact" : "fit",
});

export const imageConvert = imageOperation(
  {
    id: "image-convert",
    name: "Convertir une image",
    description: "PNG, JPEG, WebP, AVIF, HEIC, SVG, TIFF, GIF, BMP, ICO et formats anciens (PSD, TGA, PCX, PPM, JPEG 2000, DDS…) vers le format de votre choix.",
    aliases: ["png to jpg", "jpg to png", "to webp", "webp to png", "svg to png", "avif", "heic to jpg", "iphone photo", "tiff to jpg", "change image format", "render svg", "psd to png", "photoshop", "tga to png", "jp2 to jpg", "jpeg 2000", "png to bmp", "old image format"],
    outputs: ["png", "jpg", "webp", "avif", ...OLDER_CHOICES.map((choice) => choice.value)],
    fields: [formatField(false, "webp"), qualityField(90)],
  },
  read,
);

export const imageCompress = imageOperation(
  {
    id: "image-compress",
    name: "Compresser une image",
    description: "Alléger des images : qualité réduite, dimensions plus petites ou WebP.",
    aliases: ["reduce image size", "optimize image", "shrink image", "smaller jpg"],
    fields: [
      formatField(true, "same"),
      qualityField(75),
      { kind: "number", key: "maxWidth", label: "Largeur maximale", default: 0, min: 0, unit: "px", help: "0 garde la largeur." },
    ],
  },
  read,
);

export const imageResize = imageOperation(
  {
    id: "image-resize",
    name: "Redimensionner une image",
    description: "Réduire des images à une taille maximale, ou à des dimensions exactes.",
    aliases: ["scale image", "image dimensions", "thumbnail", "1920px"],
    fields: [
      { kind: "number", key: "maxWidth", label: "Largeur", default: 1920, min: 0, unit: "px", help: "0 = largeur libre." },
      { kind: "number", key: "maxHeight", label: "Hauteur", default: 0, min: 0, unit: "px", help: "0 = hauteur libre." },
      {
        kind: "select",
        key: "fit",
        label: "Ajustement",
        default: "fit",
        choices: [
          { value: "fit", label: "Garder les proportions, sans agrandir" },
          { value: "exact", label: "Exactement largeur × hauteur (étirer)" },
        ],
      },
      formatField(true, "same"),
      qualityField(90),
    ],
  },
  read,
);

export const imageRotate = imageOperation(
  {
    id: "image-rotate",
    name: "Pivoter ou retourner une image",
    description: "Tourner des images d'un quart, d'un demi ou de trois quarts de tour, ou les retourner en miroir.",
    aliases: ["rotate image", "flip image", "mirror image", "turn photo"],
    fields: [
      {
        kind: "select",
        key: "rotate",
        label: "Rotation",
        default: "90",
        choices: [
          { value: "0", label: "Aucune" },
          { value: "90", label: "90° vers la droite" },
          { value: "180", label: "180°" },
          { value: "270", label: "90° vers la gauche" },
        ],
      },
      { kind: "boolean", key: "flipHorizontal", label: "Miroir horizontal", default: false },
      { kind: "boolean", key: "flipVertical", label: "Miroir vertical", default: false },
      formatField(true, "same"),
      qualityField(92),
    ],
  },
  (options) => ({
    ...read(options),
    rotate: Number(stringOption(options, "rotate")),
    flipHorizontal: booleanOption(options, "flipHorizontal"),
    flipVertical: booleanOption(options, "flipVertical"),
  }),
);

export const imageStripMetadata: FileOperation = {
  kind: "file",
  id: "image-strip-metadata",
  name: "Supprimer les métadonnées d'une image",
  description: "Retirer les données EXIF, la position GPS, l'appareil et le XMP des JPEG et PNG, sans toucher aux pixels.",
  category: "images",
  aliases: ["remove exif", "strip exif", "remove gps", "clean photo", "privacy photo"],
  inputs: ["jpg", "png"],
  outputs: ["jpg", "png"],
  runtime: "worker",
  batch: "each",
  fields: [],
  async run([file]) {
    const { format } = await detectFile(file!);
    const bytes = new Uint8Array(await file!.arrayBuffer());
    const clean = format === "jpg" ? stripJpegMetadata(bytes) : stripPngMetadata(bytes);
    return [{ name: file!.name, blob: new Blob([clean as Uint8Array<ArrayBuffer>], { type: file!.type || `image/${format}` }) }];
  },
};

export const imageInspect: FileOperation = {
  kind: "file",
  id: "image-metadata",
  name: "Lire les métadonnées d'une image",
  description: "Afficher les données EXIF d'une photo : appareil, objectif, date, position GPS, dimensions…",
  category: "images",
  aliases: ["exif viewer", "read exif", "photo info", "gps of photo", "image info"],
  inputs: ["jpg", "png", "webp", "avif", "heic", "tiff"],
  outputs: ["json"],
  runtime: "worker",
  batch: "each",
  fields: [],
  async run([file]) {
    const { default: exifr } = await import("exifr");
    const data = (await exifr.parse(file!, { tiff: true, exif: true, gps: true, xmp: true, iptc: true, icc: false })) as
      | Record<string, unknown>
      | undefined;
    const report = data ?? { note: "This image has no metadata." };
    const json = JSON.stringify(report, (_key, value: unknown) => (value instanceof Uint8Array ? `<${value.length} bytes>` : value), 2);
    return [{ name: `${baseName(file!.name)}.metadata.json`, blob: new Blob([json], { type: "application/json" }) }];
  },
};

const FAVICON_SIZES = { ico: [16, 32, 48], png: [["favicon-32.png", 32], ["apple-touch-icon.png", 180], ["icon-192.png", 192], ["icon-512.png", 512]] } as const;

export const favicon: FileOperation = {
  kind: "file",
  id: "favicon",
  name: "Générer des favicons",
  description: "Toutes les icônes d'un site à partir d'une image : favicon.ico, icône Apple, icônes PWA, et le HTML à coller.",
  category: "images",
  aliases: ["favicon generator", "ico", "app icon", "pwa icons", "apple touch icon"],
  inputs: ["png", "jpg", "webp", "svg", "avif", "heic", ...FFMPEG_IMAGES],
  outputs: ["ico", "png"],
  runtime: "main",
  batch: "each",
  maxFiles: 1,
  fields: [],
  async run([file]) {
    const image = await decodeImage(file!);
    const render = async (size: number) => {
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext("2d")!;
      context.imageSmoothingQuality = "high";
      // Centered in a square, proportions kept.
      const width = image instanceof HTMLImageElement ? image.naturalWidth || image.width : image.width;
      const height = image instanceof HTMLImageElement ? image.naturalHeight || image.height : image.height;
      const scale = size / Math.max(width, height);
      context.drawImage(image, (size - width * scale) / 2, (size - height * scale) / 2, width * scale, height * scale);
      return encodeCanvas(canvas, "image/png", 100);
    };

    const icoImages = await Promise.all(
      FAVICON_SIZES.ico.map(async (size) => ({ size, png: new Uint8Array(await (await render(size)).arrayBuffer()) })),
    );
    const outputs = [{ name: "favicon.ico", blob: new Blob([writeIco(icoImages) as Uint8Array<ArrayBuffer>], { type: "image/x-icon" }) }];
    for (const [name, size] of FAVICON_SIZES.png) outputs.push({ name, blob: await render(size) });
    if (outputs.some((output) => output.blob.size === 0)) throw new OperationError("L'image n'a pas pu être dessinée.");
    const html = [
      '<link rel="icon" href="/favicon.ico" sizes="48x48">',
      '<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">',
      '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
      "<!-- In manifest.webmanifest: icon-192.png and icon-512.png -->",
    ].join("\n");
    outputs.push({ name: "favicon.html", blob: new Blob([html + "\n"], { type: "text/html" }) });
    return outputs;
  },
};
