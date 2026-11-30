import { baseName, detectFile } from "../../files/detect";
import { fileOption, type FileOperation, numberOption, OperationError, stringOption } from "../types";
import { parsePageRanges } from "./page-ranges";
import { loadPdf, savePdf } from "./pdf-lib";

/**
 * Adds a text, an image or a hand-drawn signature on pages of a PDF.
 * The position is in percent of the page, from its top-left corner, so it does not depend on the page size.
 * This is a *visual* signature: a picture, with no legal or cryptographic value (see pdf-sign.ts for that).
 */
export const pdfStamp: FileOperation = {
  kind: "file",
  id: "pdf-stamp",
  name: "Ajouter du texte, une image ou une signature",
  description: "Écrire du texte, placer une image ou dessiner une signature sur un PDF. Visuel uniquement : pour une signature électronique, voir « Signer avec un certificat ».",
  category: "documents",
  aliases: ["annotate pdf", "add text to pdf", "add image to pdf", "visual signature", "draw signature", "watermark", "stamp", "fill pdf"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  runtime: "worker",
  batch: "each",
  maxFiles: 1,
  fields: [
    {
      kind: "select",
      key: "kind",
      label: "Ajouter",
      default: "text",
      choices: [
        { value: "text", label: "Du texte" },
        { value: "image", label: "Une image ou une signature" },
      ],
    },
    { kind: "text", key: "text", label: "Texte", default: "", multiline: true, visibleWhen: { kind: "text" } },
    { kind: "number", key: "fontSize", label: "Taille du texte", default: 14, min: 4, max: 200, unit: "pt", visibleWhen: { kind: "text" } },
    { kind: "text", key: "color", label: "Couleur", default: "#000000", visibleWhen: { kind: "text" } },
    { kind: "file", key: "image", label: "Image", accept: "image/png,image/jpeg", help: "Ou dessinez une signature ci-dessus.", visibleWhen: { kind: "image" } },
    { kind: "number", key: "width", label: "Largeur de l'image", default: 25, min: 1, max: 100, unit: "% de la page", visibleWhen: { kind: "image" } },
    { kind: "text", key: "pages", label: "Pages", default: "1", placeholder: "1, 3-5 ou all" },
    { kind: "number", key: "x", label: "Depuis la gauche", default: 10, min: 0, max: 100, unit: "%" },
    { kind: "number", key: "y", label: "Depuis le haut", default: 10, min: 0, max: 100, unit: "%" },
  ],
  validate(_files, options) {
    if (options.kind === "text" && stringOption(options, "text").trim() === "") return "Saisissez le texte à ajouter.";
    if (options.kind === "image" && !fileOption(options, "image")) return "Choisissez une image, ou dessinez une signature.";
  },
  async run([file], options) {
    const { StandardFonts, rgb } = await import("pdf-lib");
    const doc = await loadPdf(file!, file!.name);
    const pages = doc.getPages();
    const targets = parsePageRanges(stringOption(options, "pages"), pages.length).flat();
    const x = numberOption(options, "x") / 100;
    const y = numberOption(options, "y") / 100;

    if (options.kind === "image") {
      const imageFile = fileOption(options, "image")!;
      const { format } = await detectFile(imageFile);
      const bytes = new Uint8Array(await imageFile.arrayBuffer());
      if (format !== "png" && format !== "jpg") throw new OperationError("L'image doit être un PNG ou un JPEG.");
      const image = format === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      for (const index of targets) {
        const page = pages[index]!;
        const { width, height } = page.getSize();
        const drawWidth = (numberOption(options, "width") / 100) * width;
        const drawHeight = drawWidth * (image.height / image.width);
        // shortcut: positions assume an unrotated page; a page with /Rotate gets the stamp in its unrotated frame.
        page.drawImage(image, { x: x * width, y: height - y * height - drawHeight, width: drawWidth, height: drawHeight });
      }
    } else {
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const size = numberOption(options, "fontSize");
      const color = parseHexColor(stringOption(options, "color"));
      const text = stringOption(options, "text");
      try {
        font.encodeText(text);
      } catch {
        throw new OperationError("Le texte contient des caractères que la police standard des PDF ne sait pas écrire (alphabet latin seulement).");
      }
      for (const index of targets) {
        const page = pages[index]!;
        const { width, height } = page.getSize();
        page.drawText(text, { x: x * width, y: height - y * height - size, size, font, color: rgb(...color), lineHeight: size * 1.2 });
      }
    }
    return [{ name: `${baseName(file!.name)}-modifie.pdf`, blob: await savePdf(doc) }];
  },
};

function parseHexColor(hex: string): [number, number, number] {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) throw new OperationError(`« ${hex} » n'est pas une couleur comme #1a2b3c.`);
  const value = parseInt(match[1]!, 16);
  return [(value >> 16) / 255, ((value >> 8) & 0xff) / 255, (value & 0xff) / 255];
}
