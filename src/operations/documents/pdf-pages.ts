import { baseName } from "../../files/detect";
import { type FileOperation, OperationError, stringOption, throwIfAborted } from "../types";
import { parsePageRanges, parseRotations } from "./page-ranges";
import { loadPdf, savePdf } from "./pdf-lib";

export const pdfMerge: FileOperation = {
  kind: "file",
  id: "pdf-merge",
  name: "Fusionner des PDF",
  description: "Assembler plusieurs PDF en un seul, dans l'ordre de la liste.",
  category: "documents",
  aliases: ["combine pdf", "join pdf", "merge documents", "concatenate pdf"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  runtime: "worker",
  batch: "all",
  minFiles: 2,
  fields: [],
  async run(files, _options, { signal, progress }) {
    const { PDFDocument } = await import("pdf-lib");
    const merged = await PDFDocument.create();
    for (const [index, file] of files.entries()) {
      throwIfAborted(signal);
      progress(index / files.length, `Ajout de ${file.name}`);
      const source = await loadPdf(file, file.name);
      const pages = await merged.copyPages(source, source.getPageIndices());
      for (const page of pages) merged.addPage(page);
    }
    return [{ name: `${baseName(files[0]!.name)}-fusionne.pdf`, blob: await savePdf(merged) }];
  },
};

export const pdfSplit: FileOperation = {
  kind: "file",
  id: "pdf-split",
  name: "Diviser un PDF",
  description: "Découper un PDF en plusieurs fichiers : un par page, ou un par plage de pages.",
  category: "documents",
  aliases: ["split pdf", "separate pages", "cut pdf", "burst pdf"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  runtime: "worker",
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "mode",
      label: "Découper en",
      default: "pages",
      choices: [
        { value: "pages", label: "Un fichier par page" },
        { value: "ranges", label: "Un fichier par plage" },
      ],
    },
    { kind: "text", key: "ranges", label: "Plages", default: "", placeholder: "1-3, 4-6, 7-", help: "Chaque plage donne un fichier.", visibleWhen: { mode: "ranges" } },
  ],
  validate(_files, options) {
    if (options.mode === "ranges" && stringOption(options, "ranges").trim() === "") return "Indiquez les plages, comme 1-3, 4-6.";
  },
  async run([file], options, { signal, progress }) {
    const { PDFDocument } = await import("pdf-lib");
    const source = await loadPdf(file!, file!.name);
    const count = source.getPageCount();
    const groups = options.mode === "ranges"
      ? parsePageRanges(stringOption(options, "ranges"), count)
      : source.getPageIndices().map((index) => [index]);

    const outputs = [];
    for (const [index, group] of groups.entries()) {
      throwIfAborted(signal);
      progress(index / groups.length);
      const part = await PDFDocument.create();
      for (const page of await part.copyPages(source, group)) part.addPage(page);
      const label = group.length === 1 ? `${group[0]! + 1}` : `${group[0]! + 1}-${group.at(-1)! + 1}`;
      outputs.push({ name: `${baseName(file!.name)}-p${label}.pdf`, blob: await savePdf(part) });
    }
    return outputs;
  },
};

export const pdfOrganize: FileOperation = {
  kind: "file",
  id: "pdf-organize",
  name: "Organiser les pages",
  description: "Réordonner, supprimer, extraire et faire pivoter les pages d'un PDF.",
  category: "documents",
  aliases: ["reorder pages", "delete pages", "remove pages", "extract pages", "rotate pdf", "rearrange pdf", "move pages"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  runtime: "worker",
  batch: "each",
  maxFiles: 1,
  fields: [
    { kind: "text", key: "pages", label: "Pages à garder, dans l'ordre", default: "all", placeholder: "3, 1, 2, 5-8", help: "Les pages absentes sont supprimées." },
    { kind: "text", key: "rotations", label: "Rotations", default: "", placeholder: "1:90, 4:180", help: "page:degrés, vers la droite." },
  ],
  async run([file], options, { progress }) {
    const { PDFDocument, degrees } = await import("pdf-lib");
    const source = await loadPdf(file!, file!.name);
    const count = source.getPageCount();
    const order = parsePageRanges(stringOption(options, "pages"), count).flat();
    if (order.length === 0) throw new OperationError("Gardez au moins une page.");
    const rotations = parseRotations(stringOption(options, "rotations"), count);

    progress(undefined, "Création du PDF");
    const result = await PDFDocument.create();
    const pages = await result.copyPages(source, order);
    pages.forEach((page, index) => {
      const extra = rotations.get(order[index]!) ?? 0;
      if (extra) page.setRotation(degrees((page.getRotation().angle + extra + 360) % 360));
      result.addPage(page);
    });
    return [{ name: `${baseName(file!.name)}-organise.pdf`, blob: await savePdf(result) }];
  },
};
