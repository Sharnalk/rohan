import { archiveCreate, archiveExtract, archiveToZip, gzip } from "./archives/archive-operations";
import { fileDecrypt, fileEncrypt } from "./archives/encrypt";
import { batchRename, checksum, fileCompare, fileInfo } from "./archives/file-tools";
import { contactsCsv } from "./data/contacts";
import { csvToXlsx, xlsxToCsv } from "./data/csv-xlsx";
import * as text from "./data/text-operations";
import { imagesToPdf } from "./documents/images-to-pdf";
import { pdfEdit } from "./documents/pdf-edit";
import { pdfForm } from "./documents/pdf-form";
import { pdfToImages } from "./documents/pdf-images";
import { pdfMetadata } from "./documents/pdf-metadata";
import { pdfOcr } from "./documents/pdf-ocr";
import { pdfMerge, pdfOrganize, pdfSplit } from "./documents/pdf-pages";
import { pdfRedact } from "./documents/pdf-redact";
import { pdfSign } from "./documents/pdf-sign";
import { pdfStamp } from "./documents/pdf-stamp";
import { pdfToText } from "./documents/pdf-text";
import { pdfVerify } from "./documents/pdf-verify";
import { photoScan } from "./documents/photo-scan";
import { documentConvert, officeModernize, pdfCompress, pdfProtect, pdfUnlock } from "./documents/server-documents";
import { imageBlur } from "./images/blur";
import { imageRemoveBackground } from "./images/background";
import { imageToText } from "./images/image-text";
import { imageAdjust, imageCrop, imageWatermark } from "./images/retouch";
import { qrCreate, qrRead } from "./images/qr";
import { favicon, imageCompress, imageConvert, imageInspect, imageResize, imageRotate, imageStripMetadata } from "./images/image-operations";
import { audioConvert, audioMerge, audioNormalize, audioTrim } from "./media/audio-operations";
import * as video from "./media/video-operations";
import * as system from "./system/system-operations";
import type { Category, FileOperation, Operation, Options } from "./types";

/**
 * Every operation of rohan, in catalog order. Adding a tool = writing its module and listing it here.
 * Modules load their heavy libraries on first use, so this list stays cheap to import (the worker imports it too).
 */
export const OPERATIONS: Operation[] = [
  pdfToText, pdfToImages, pdfMerge, imagesToPdf, photoScan, pdfSplit, pdfOrganize, pdfEdit, pdfForm, pdfStamp, pdfSign, pdfVerify, pdfRedact, pdfOcr, pdfMetadata, pdfCompress, pdfProtect, pdfUnlock, documentConvert, officeModernize,
  video.videoConvert, video.videoCompress, video.videoTrim, video.videoMerge, video.videoResize, video.videoExtractAudio,
  video.videoBlur, video.videoFrames, video.videoGif, video.videoSubtitles, video.mediaInfo,
  imageConvert, imageCompress, imageResize, imageRotate, imageCrop, imageAdjust, imageRemoveBackground, imageToText, imageWatermark, imageBlur, imageStripMetadata, imageInspect, qrCreate, qrRead, favicon,
  audioConvert, audioTrim, audioMerge, audioNormalize,
  text.jsonFormat, text.yamlJson, text.tomlJson, text.xmlFormat, text.csvJson, text.jsonCsv, csvToXlsx, xlsxToCsv, contactsCsv, text.base64, text.urlEncode,
  text.jwtDecode, text.hashText, text.sqlFormat, text.diffCheck, text.markdownHtml,
  system.subnetCalculator, system.pcapCsv, system.harCsv, system.certificateDecode, system.urlParse,
  system.timestampConvert, system.numberBase, system.chmodCalculator, system.iniJson, system.textEncoding, system.hexDump,
  archiveExtract, archiveToZip, archiveCreate, gzip, fileEncrypt, fileDecrypt, checksum, fileInfo, fileCompare, batchRename,
];

export const CATEGORIES: { id: Category; name: string; description: string }[] = [
  { id: "documents", name: "Documents", description: "Conversion de PDF, pages, signatures, métadonnées et documents bureautiques." },
  { id: "video", name: "Vidéo", description: "Convertir, compresser, couper, fusionner, redimensionner et extraire." },
  { id: "images", name: "Images", description: "Convertir, compresser, redimensionner, pivoter, nettoyer les métadonnées et créer des favicons." },
  { id: "audio", name: "Audio", description: "Convertir, couper, fusionner et normaliser des fichiers audio." },
  { id: "data", name: "Outils développeur", description: "Formateurs, convertisseurs, encodeurs et décodeurs de données texte." },
  { id: "system", name: "Réseau et système", description: "Sous-réseaux, captures réseau, certificats, horodatages, droits Unix, encodages et fichiers de configuration." },
  { id: "archives", name: "Archives et fichiers", description: "ZIP et TAR, sommes de contrôle, types de fichiers, comparaison et renommage." },
];

const byId = new Map(OPERATIONS.map((operation) => [operation.id, operation]));

export function getOperation(id: string): Operation | undefined {
  return byId.get(id);
}

export function operationsIn(category: Category): Operation[] {
  return OPERATIONS.filter((operation) => operation.category === category);
}

/** The formats that tools name in their inputs, in one category or in all. */
export function formatsIn(category?: Category): string[] {
  const formats = OPERATIONS.flatMap((operation) =>
    operation.kind === "file" && (!category || operation.category === category) ? operation.inputs : [],
  );
  return [...new Set(formats)].filter((format) => format !== "*").sort();
}

export function acceptsFormat(operation: FileOperation, format: string): boolean {
  return operation.inputs.includes(format) || operation.inputs.includes("*");
}

/**
 * Orders the tools offered for dropped files: with several files, the ones that combine them (merge, images to PDF)
 * come first; tools that need more files than dropped go last. Otherwise the catalog order is kept.
 */
export function rankFor(operations: FileOperation[], fileCount: number): FileOperation[] {
  const score = (operation: FileOperation) =>
    (operation.minFiles ?? 1) > fileCount ? 2 : fileCount > 1 && operation.batch === "all" ? 0 : 1;
  return [...operations].sort((a, b) => score(a) - score(b));
}

/**
 * Operations that can take all these formats. "Specific" ones (that name the format) come first;
 * the generic ones that accept any file (checksum, archive…) are listed apart.
 */
export function operationsFor(formats: string[]): { specific: FileOperation[]; generic: FileOperation[] } {
  const fileOperations = OPERATIONS.filter((operation): operation is FileOperation => operation.kind === "file");
  const unique = [...new Set(formats)];
  return {
    specific: fileOperations.filter((operation) => !operation.inputs.includes("*") && unique.every((format) => operation.inputs.includes(format))),
    generic: fileOperations.filter((operation) => operation.inputs.includes("*")),
  };
}

/**
 * The options that make `operation` write `format`: the choice of a select whose value is the format ("jpg"),
 * or whose label names its extension ("Markdown (.md)"). Empty when the tool has no such choice.
 */
export function presetFor(operation: Operation, format: string): Options {
  for (const field of operation.fields) {
    if (field.kind !== "select") continue;
    const choice = field.choices.find((option) => option.value === format || option.label.toLowerCase().includes(`(.${format})`));
    if (choice) return { [field.key]: choice.value };
  }
  return {};
}

/**
 * Every format a file can be turned into, each with the first tool (catalog order) that does it:
 * PDF → PNG, JPG, WEBP, MD, TXT, HTML… A tool counts when it has a choice for that format, or writes only it.
 */
export function conversionsFrom(format: string): { to: string; operation: FileOperation; preset: Options }[] {
  const found = new Map<string, { operation: FileOperation; preset: Options }>();
  for (const operation of operationsFor([format]).specific) {
    for (const to of operation.outputs) {
      if (to === format || to === "*" || found.has(to)) continue;
      const preset = presetFor(operation, to);
      // A single "txt"/"json" output is a report (media info, EXIF), not a conversion.
      if (Object.keys(preset).length > 0 || (operation.outputs.length === 1 && to !== "txt" && to !== "json")) found.set(to, { operation, preset });
    }
  }
  return [...found].map(([to, value]) => ({ to, ...value }));
}
