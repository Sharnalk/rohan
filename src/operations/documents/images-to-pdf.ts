import { baseName, detectFile } from "../../files/detect";
import { FFMPEG_IMAGES, transformImage } from "../images/transform";
import { type FileOperation, stringOption, throwIfAborted } from "../types";
import { savePdf } from "./pdf-lib";

const A4 = { width: 595.28, height: 841.89, margin: 36 };

/** JPEG and PNG go into the PDF as they are; other formats, and rotated phone photos, are re-encoded first. */
async function embeddable(file: File): Promise<{ format: "jpg" | "png"; bytes: ArrayBuffer }> {
  const { format } = await detectFile(file);
  // pdf-lib ignores the EXIF orientation: a photo taken upright would land sideways.
  const rotated = format === "jpg" && ((await (await import("exifr")).orientation(file).catch(() => 1)) ?? 1) !== 1;
  if ((format === "jpg" && !rotated) || format === "png") return { format, bytes: await file.arrayBuffer() };
  const target = format === "jpg" ? "jpg" : "png";
  const { blob } = await transformImage(file, format, { format: target, quality: 92, maxWidth: 0, maxHeight: 0, fit: "fit" });
  return { format: target, bytes: await blob.arrayBuffer() };
}

export const imagesToPdf: FileOperation = {
  kind: "file",
  id: "images-to-pdf",
  name: "Images en PDF",
  description: "Rassembler plusieurs images dans un PDF, une page chacune, dans l'ordre de la liste.",
  category: "documents",
  aliases: ["jpg en pdf", "photos en pdf", "fusionner images", "jpg to pdf", "png to pdf", "merge images", "combine photos", "photos to pdf", "scan to pdf"],
  inputs: ["jpg", "png", "webp", "avif", "heic", "gif", "bmp", "svg", ...FFMPEG_IMAGES],
  outputs: ["pdf"],
  runtime: "main",
  batch: "all",
  fields: [
    {
      kind: "select",
      key: "page",
      label: "Taille des pages",
      default: "image",
      choices: [
        { value: "image", label: "Celle de chaque image" },
        { value: "a4", label: "A4, image ajustée avec une marge" },
      ],
    },
  ],
  async run(files, options, { signal, progress }) {
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.create();
    for (const [index, file] of files.entries()) {
      throwIfAborted(signal);
      progress(index / files.length, `Image ${index + 1} sur ${files.length}`);
      const { format, bytes } = await embeddable(file);
      const image = format === "jpg" ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
      // Pixels at 96 dpi, the size the image has on screen.
      const width = image.width * 0.75;
      const height = image.height * 0.75;
      if (stringOption(options, "page") === "a4") {
        const [pageWidth, pageHeight] = width > height ? [A4.height, A4.width] : [A4.width, A4.height];
        const scale = Math.min((pageWidth - 2 * A4.margin) / width, (pageHeight - 2 * A4.margin) / height, 1);
        const page = doc.addPage([pageWidth, pageHeight]);
        page.drawImage(image, { x: (pageWidth - width * scale) / 2, y: (pageHeight - height * scale) / 2, width: width * scale, height: height * scale });
      } else {
        doc.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
      }
    }
    return [{ name: `${baseName(files[0]!.name)}.pdf`, blob: await savePdf(doc) }];
  },
};
