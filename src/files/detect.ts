/**
 * Recognises a file from its first bytes (its "signature"), then from its extension.
 * The declared MIME type of a File comes from its name only, so it is not trusted.
 */

export interface DetectedFile {
  /** Canonical extension used by the operations ("jpg", not "jpeg"). */
  format: string;
  mime: string;
  /** "signature": recognised from the content; "extension": from the name only. */
  source: "signature" | "extension" | "unknown";
}

/** Bytes read from the start of the file: enough for every signature below (tar's is at 257). */
const HEAD_SIZE = 512;

/** Spellings that mean the same format. */
const ALIASES: Record<string, string> = {
  jpeg: "jpg", jpe: "jpg", jfif: "jpg", tif: "tiff", htm: "html", yml: "yaml", markdown: "md",
  tgz: "tar.gz", m4v: "mp4", oga: "ogg", heif: "heic", text: "txt", pfx: "p12",
};

export const MIME_TYPES: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  avif: "image/avif", heic: "image/heic", bmp: "image/bmp", tiff: "image/tiff", ico: "image/x-icon",
  svg: "image/svg+xml", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska",
  avi: "video/x-msvideo", mp3: "audio/mpeg", wav: "audio/wav", flac: "audio/flac", ogg: "audio/ogg",
  opus: "audio/opus", m4a: "audio/mp4", aac: "audio/aac", zip: "application/zip", gz: "application/gzip",
  "tar.gz": "application/gzip", tar: "application/x-tar", "7z": "application/x-7z-compressed",
  rar: "application/vnd.rar", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text", ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation", epub: "application/epub+zip",
  doc: "application/msword", xls: "application/vnd.ms-excel", ppt: "application/vnd.ms-powerpoint",
  rtf: "application/rtf", txt: "text/plain", md: "text/markdown", html: "text/html", csv: "text/csv",
  json: "application/json", xml: "application/xml", yaml: "application/yaml", toml: "application/toml",
  sql: "application/sql", srt: "application/x-subrip", vtt: "text/vtt", ass: "text/x-ssa",
  p12: "application/x-pkcs12",
};

/** Lower-case extension of a file name, with aliases resolved. "archive.tar.gz" → "tar.gz". */
export function extensionOf(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".tar.gz")) return "tar.gz";
  const dot = lower.lastIndexOf(".");
  const ext = dot > 0 ? lower.slice(dot + 1) : "";
  return ALIASES[ext] ?? ext;
}

/** Name without its extension: "report.final.pdf" → "report.final", "a.tar.gz" → "a". */
export function baseName(name: string): string {
  if (name.toLowerCase().endsWith(".tar.gz")) return name.slice(0, -7);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

/** Formats stored in a ZIP container: only the extension tells them apart. */
const ZIP_BASED = new Set(["docx", "xlsx", "pptx", "odt", "ods", "odp", "epub"]);

/** Formats stored in an ISO media ("ftyp") box: the brand says which one. */
function isoMediaFormat(brand: string, ext: string): string {
  if (["heic", "heix", "mif1", "msf1"].includes(brand)) return "heic";
  if (brand === "avif" || brand === "avis") return "avif";
  if (brand === "qt  ") return "mov";
  if (brand.startsWith("M4A")) return "m4a";
  return ext === "m4a" || ext === "mov" ? ext : "mp4";
}

/** Format from the content, or undefined when no signature matches. `ext` breaks ties between containers. */
export function detectSignature(bytes: Uint8Array, ext: string): string | undefined {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return "pdf"; // %PDF
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return "png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpg";
  if (ascii(bytes, 0, 4) === "GIF8") return "gif";
  if (ascii(bytes, 0, 4) === "RIFF") {
    const kind = ascii(bytes, 8, 12);
    if (kind === "WEBP") return "webp";
    if (kind === "WAVE") return "wav";
    if (kind === "AVI ") return "avi";
  }
  if (ascii(bytes, 4, 8) === "ftyp") return isoMediaFormat(ascii(bytes, 8, 12), ext);
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return ext === "mkv" ? "mkv" : "webm";
  if (ascii(bytes, 0, 4) === "OggS") return ext === "opus" ? "opus" : "ogg";
  if (ascii(bytes, 0, 4) === "fLaC") return "flac";
  if (ascii(bytes, 0, 3) === "ID3" || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe6) === 0xe2)) return "mp3";
  if (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xf6) === 0xf0) return "aac"; // ADTS
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])) {
    return ZIP_BASED.has(ext) ? ext : "zip";
  }
  if (startsWith(bytes, [0x1f, 0x8b])) return ext === "tar.gz" ? "tar.gz" : "gz";
  if (ascii(bytes, 257, 262) === "ustar") return "tar";
  if (startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return "7z";
  if (ascii(bytes, 0, 4) === "Rar!") return "rar";
  if (ascii(bytes, 0, 2) === "BM") return "bmp";
  if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])) return "tiff";
  if (startsWith(bytes, [0x00, 0x00, 0x01, 0x00])) return "ico";
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) return ["doc", "xls", "ppt"].includes(ext) ? ext : "doc";
  if (ascii(bytes, 0, 5) === "{\\rtf") return "rtf";
  // Text formats have no signature, except SVG which is recognisable XML.
  const start = new TextDecoder().decode(bytes).trimStart().slice(0, 300).toLowerCase();
  if (start.startsWith("<svg") || ((start.startsWith("<?xml") || start.startsWith("<!--")) && start.includes("<svg"))) return "svg";
  return undefined;
}

/** True when the bytes look like UTF-8 text (no NUL, decodes cleanly). */
export function looksLikeText(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  try {
    // The last character may be cut by the 512-byte window: drop up to 3 trailing bytes.
    new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, Math.max(0, bytes.length - 3)));
    return true;
  } catch {
    return false;
  }
}

/** Text formats recognised by their extension once the content is known to be text. */
const TEXT_FORMATS = new Set(["txt", "md", "html", "csv", "json", "xml", "yaml", "toml", "sql", "srt", "vtt", "ass"]);

export function detectBytes(bytes: Uint8Array, name: string): DetectedFile {
  const ext = extensionOf(name);
  const signed = detectSignature(bytes, ext);
  if (signed) return { format: signed, mime: MIME_TYPES[signed] ?? "application/octet-stream", source: "signature" };
  if (looksLikeText(bytes)) {
    const format = TEXT_FORMATS.has(ext) ? ext : "txt";
    return { format, mime: MIME_TYPES[format] ?? "text/plain", source: TEXT_FORMATS.has(ext) ? "extension" : "signature" };
  }
  // .p12 certificates are DER without a fixed signature: trust the extension.
  if (MIME_TYPES[ext]) return { format: ext, mime: MIME_TYPES[ext]!, source: "extension" };
  return { format: ext || "bin", mime: "application/octet-stream", source: "unknown" };
}

export async function detectFile(file: Blob & { name: string }): Promise<DetectedFile> {
  const bytes = new Uint8Array(await file.slice(0, HEAD_SIZE).arrayBuffer());
  return detectBytes(bytes, file.name);
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = size / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}
