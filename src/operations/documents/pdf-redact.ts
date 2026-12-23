import { baseName } from "../../files/detect";
import { encodeCanvas } from "../images/transform";
import { type FileOperation, throwIfAborted } from "../types";
import { readZones, toPixels } from "../zones";
import { drawPage, openForDrawing } from "./pdf-images";
import { savePdf } from "./pdf-lib";

const DPI = 200;

/**
 * Redaction that cannot be undone. A black box over the text of a PDF hides nothing: the text is still in the file.
 * Here every page becomes a picture, with the boxes painted into its pixels, in a brand new PDF: no text, no
 * annotation, no metadata, no attached file of the original is copied.
 * All the pages, even those without a box: pages share resources and links, through which hidden content could follow.
 */
export const pdfRedact: FileOperation = {
  kind: "file",
  id: "pdf-redact",
  name: "Caviarder un PDF",
  description: "Supprimer pour de bon des noms, IBAN, adresses ou signatures d'un PDF. Les zones noires remplacent le contenu, qui n'est plus dans le fichier.",
  category: "documents",
  aliases: ["redact pdf", "caviardage", "masquer pdf", "censurer", "anonymiser", "anonymize pdf", "black out", "hide text pdf", "rgpd", "gdpr"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  runtime: "main",
  batch: "each",
  maxFiles: 1,
  needsEditor: true,
  fields: [],
  validate(_files, options) {
    if (readZones(options).length === 0) return "Dessinez au moins une zone à supprimer.";
  },
  async run([file], options, { signal, progress }) {
    const { PDFDocument } = await import("pdf-lib");
    const zones = readZones(options);
    const pdf = await openForDrawing(file!);
    try {
      const doc = await PDFDocument.create();
      for (let index = 0; index < pdf.numPages; index++) {
        throwIfAborted(signal);
        progress(index / pdf.numPages, `Page ${index + 1} / ${pdf.numPages}`);
        const canvas = await drawPage(pdf, index, DPI / 72);
        const context = canvas.getContext("2d")!;
        context.fillStyle = "#000";
        for (const zone of zones.filter(({ page }) => page === index + 1)) {
          const { x, y, width, height } = toPixels(zone, canvas.width, canvas.height);
          context.fillRect(x, y, width, height);
        }
        const image = await doc.embedJpg(await (await encodeCanvas(canvas, "image/jpeg", 88)).arrayBuffer());
        canvas.width = 0;
        const { width, height } = (await pdf.getPage(index + 1)).getViewport({ scale: 1 });
        doc.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
      }
      return [{ name: `${baseName(file!.name)}-caviarde.pdf`, blob: await savePdf(doc) }];
    } finally {
      void pdf.loadingTask.destroy();
    }
  },
};
