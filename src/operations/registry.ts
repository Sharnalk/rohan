import { archiveCreate, archiveExtract, gzip } from "./archives/archive-operations";
import { batchRename, checksum, fileCompare, fileInfo } from "./archives/file-tools";
import { csvToXlsx } from "./data/csv-xlsx";
import * as text from "./data/text-operations";
import { imagesToPdf } from "./documents/images-to-pdf";
import { pdfMetadata } from "./documents/pdf-metadata";
import { pdfMerge, pdfOrganize, pdfSplit } from "./documents/pdf-pages";
import { pdfSign } from "./documents/pdf-sign";
import { pdfStamp } from "./documents/pdf-stamp";
import { pdfToText } from "./documents/pdf-text";
import { documentConvert, pdfCompress, pdfProtect, pdfUnlock } from "./documents/server-documents";
import { favicon, imageCompress, imageConvert, imageInspect, imageResize, imageRotate, imageStripMetadata } from "./images/image-operations";
import { audioConvert, audioMerge, audioNormalize, audioTrim } from "./media/audio-operations";
import * as video from "./media/video-operations";
import type { Category, FileOperation, Operation } from "./types";

/**
 * Every operation of rohan, in catalog order. Adding a tool = writing its module and listing it here.
 * Modules load their heavy libraries on first use, so this list stays cheap to import (the worker imports it too).
 */
export const OPERATIONS: Operation[] = [
  pdfToText, pdfMerge, imagesToPdf, pdfSplit, pdfOrganize, pdfStamp, pdfSign, pdfMetadata, pdfCompress, pdfProtect, pdfUnlock, documentConvert,
  video.videoConvert, video.videoCompress, video.videoTrim, video.videoMerge, video.videoResize, video.videoExtractAudio,
  video.videoFrames, video.videoGif, video.videoSubtitles, video.mediaInfo,
  imageConvert, imageCompress, imageResize, imageRotate, imageStripMetadata, imageInspect, favicon,
  audioConvert, audioTrim, audioMerge, audioNormalize,
  text.jsonFormat, text.yamlJson, text.tomlJson, text.xmlFormat, text.csvJson, csvToXlsx, text.base64, text.urlEncode,
  text.jwtDecode, text.hashText, text.sqlFormat, text.diffCheck, text.markdownHtml,
  archiveExtract, archiveCreate, gzip, checksum, fileInfo, fileCompare, batchRename,
];

export const CATEGORIES: { id: Category; name: string; description: string }[] = [
  { id: "documents", name: "Documents", description: "Conversion de PDF, pages, signatures, métadonnées et documents bureautiques." },
  { id: "video", name: "Vidéo", description: "Convertir, compresser, couper, fusionner, redimensionner et extraire." },
  { id: "images", name: "Images", description: "Convertir, compresser, redimensionner, pivoter, nettoyer les métadonnées et créer des favicons." },
  { id: "audio", name: "Audio", description: "Convertir, couper, fusionner et normaliser des fichiers audio." },
  { id: "data", name: "Outils développeur", description: "Formateurs, convertisseurs, encodeurs et décodeurs de données texte." },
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
