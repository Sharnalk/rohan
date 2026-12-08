import type { Category } from "./types";

/**
 * Website addresses, in French: rohan.anas-dev.com/fusionner-pdf. Search engines index them, so they never change
 * once published (the tool ids can).
 */
export const TOOL_SLUGS: Record<string, string> = {
  "pdf-to-text": "pdf-en-texte",
  "pdf-to-images": "pdf-en-images",
  "pdf-merge": "fusionner-pdf",
  "images-to-pdf": "images-en-pdf",
  "pdf-split": "diviser-pdf",
  "pdf-organize": "organiser-pdf",
  "pdf-stamp": "ajouter-texte-image-pdf",
  "pdf-sign": "signer-pdf-certificat",
  "pdf-metadata": "metadonnees-pdf",
  "pdf-compress": "compresser-pdf",
  "pdf-protect": "proteger-pdf",
  "pdf-unlock": "deverrouiller-pdf",
  "document-convert": "convertir-document",
  "video-convert": "convertir-video",
  "video-compress": "compresser-video",
  "video-trim": "couper-video",
  "video-merge": "fusionner-videos",
  "video-resize": "redimensionner-video",
  "video-extract-audio": "extraire-audio-video",
  "video-frames": "extraire-images-video",
  "video-gif": "video-en-gif",
  "video-subtitles": "extraire-sous-titres",
  "media-info": "informations-media",
  "image-convert": "convertir-image",
  "image-compress": "compresser-image",
  "image-resize": "redimensionner-image",
  "image-rotate": "pivoter-image",
  "image-strip-metadata": "supprimer-exif",
  "image-metadata": "lire-exif",
  favicon: "generer-favicon",
  "audio-convert": "convertir-audio",
  "audio-trim": "couper-audio",
  "audio-merge": "fusionner-audio",
  "audio-normalize": "normaliser-volume",
  "json-format": "formater-json",
  "yaml-json": "yaml-json",
  "toml-json": "toml-json",
  "xml-format": "formater-xml",
  "csv-json": "csv-en-json",
  "csv-xlsx": "csv-en-excel",
  "xlsx-csv": "excel-en-csv",
  "json-csv": "json-en-csv",
  base64: "base64",
  "url-encode": "encoder-url",
  "jwt-decode": "decoder-jwt",
  "hash-text": "generer-hash",
  "sql-format": "formater-sql",
  diff: "comparer-textes",
  "markdown-html": "markdown-html",
  "archive-extract": "extraire-archive",
  "archive-create": "creer-archive-zip",
  gzip: "gzip",
  checksum: "somme-de-controle",
  "file-info": "type-de-fichier",
  "file-compare": "comparer-fichiers",
  "batch-rename": "renommer-fichiers",
};

export const CATEGORY_SLUGS: Record<Category, string> = {
  documents: "documents",
  video: "video",
  images: "images",
  audio: "audio",
  data: "outils-developpeur",
  archives: "archives",
};

const TOOL_BY_SLUG = new Map(Object.entries(TOOL_SLUGS).map(([id, slug]) => [slug, id]));
const CATEGORY_BY_SLUG = new Map(Object.entries(CATEGORY_SLUGS).map(([category, slug]) => [slug, category as Category]));

export const toolSlug = (id: string): string => TOOL_SLUGS[id] ?? id;
export const toolFromSlug = (slug: string): string | undefined => TOOL_BY_SLUG.get(slug);
export const categoryFromSlug = (slug: string): Category | undefined => CATEGORY_BY_SLUG.get(slug);
