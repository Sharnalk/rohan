import { baseName } from "../../files/detect";
import { READABLE } from "../images/image-operations";
import { clean, type Corners, flatten, type Point, type ScanMode } from "../images/scan";
import { encodeCanvas, toCanvas } from "../images/transform";
import { type FileOperation, OperationError, type Options, stringOption, throwIfAborted } from "../types";
import { savePdf } from "./pdf-lib";

const A4 = { width: 595.28, height: 841.89 };

/** Corners of each photo, in fractions of its size, by file. Travels as JSON in the options. */
export type PhotoCorners = Record<string, Corners>;
export const WHOLE_PHOTO: Corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
/** Files have no id: these three together do not repeat in practice. */
export const photoKey = (file: File) => `${file.name}|${file.size}|${file.lastModified}`;
export const readCorners = (options: Options): PhotoCorners => JSON.parse(stringOption(options, "corners") || "{}") as PhotoCorners;

/** The corners go around the sheet without crossing: every turn is in the same direction. */
export function isConvex(corners: Corners): boolean {
  return corners.every((corner, index) => {
    const next = corners[(index + 1) % 4]!;
    const after = corners[(index + 2) % 4]!;
    return (next[0] - corner[0]) * (after[1] - next[1]) - (next[1] - corner[1]) * (after[0] - next[0]) > 1e-4;
  });
}

export const photoScan: FileOperation = {
  kind: "file",
  id: "photo-scan",
  name: "Photo en scan propre",
  description: "Transformer la photo d'une feuille en page de scan : redressée, recadrée, sans ombre, en PDF. Une page par photo.",
  category: "documents",
  aliases: ["scan photo", "photo to scan", "document scanner", "scanner", "numériser", "redresser photo", "perspective", "camscanner", "photo to pdf"],
  inputs: READABLE,
  outputs: ["pdf"],
  runtime: "main",
  batch: "all",
  needsEditor: true,
  fields: [
    {
      kind: "select",
      key: "mode",
      label: "Rendu",
      default: "color",
      choices: [
        { value: "color", label: "Couleur, papier blanchi" },
        { value: "gray", label: "Niveaux de gris" },
        { value: "black", label: "Noir et blanc" },
      ],
    },
  ],
  validate(_files, options) {
    if (Object.values(readCorners(options)).some((corners) => !isConvex(corners))) return "Les coins d'une photo se croisent : replacez-les autour de la feuille.";
  },
  async run(files, options, { signal, progress }) {
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.create();
    const corners = readCorners(options);
    const mode = stringOption(options, "mode") as ScanMode;
    if (!["color", "gray", "black"].includes(mode)) throw new OperationError("Rendu inconnu.");
    for (const [index, file] of files.entries()) {
      throwIfAborted(signal);
      progress(index / files.length, `Image ${index + 1} sur ${files.length}`);
      const canvas = await toCanvas(file);
      const { width, height } = canvas;
      const page = flatten(
        canvas.getContext("2d")!.getImageData(0, 0, width, height) as { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> },
        (corners[photoKey(file)] ?? WHOLE_PHOTO).map(([x, y]): Point => [x * width, y * height]) as Corners,
      );
      clean(page, mode);
      canvas.width = page.width;
      canvas.height = page.height;
      canvas.getContext("2d")!.putImageData(new ImageData(page.data, page.width, page.height), 0, 0);
      // Two colours only: PNG is both smaller and sharper than JPEG.
      const image = mode === "black"
        ? await doc.embedPng(await (await encodeCanvas(canvas, "image/png", 100)).arrayBuffer())
        : await doc.embedJpg(await (await encodeCanvas(canvas, "image/jpeg", 85)).arrayBuffer());
      canvas.width = 0;
      // As wide as A4 (or as high, lying down), with the proportions of the sheet.
      const pageWidth = page.width > page.height ? A4.height : A4.width;
      const pageHeight = (pageWidth * page.height) / page.width;
      doc.addPage([pageWidth, pageHeight]).drawImage(image, { x: 0, y: 0, width: pageWidth, height: pageHeight });
    }
    return [{ name: `${baseName(files[0]!.name)}-scan.pdf`, blob: await savePdf(doc) }];
  },
};
