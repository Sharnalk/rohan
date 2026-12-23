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
export const ALIASES: Record<string, string> = {
  jpeg: "jpg", jpe: "jpg", jfif: "jpg", tif: "tiff", htm: "html", yml: "yaml", markdown: "md",
  tgz: "tar.gz", m4v: "mp4", oga: "ogg", heif: "heic", text: "txt", pfx: "p12",
  mpeg: "mpg", mpe: "mpg", vob: "mpg", m2v: "mpg", mts: "ts", m2ts: "ts", asf: "wmv", "3g2": "3gp", f4v: "mp4", divx: "avi", rmvb: "rm",
  aif: "aiff", aifc: "aiff", snd: "au", pbm: "ppm", pgm: "ppm", pnm: "ppm", j2k: "jp2", jpx: "jp2",
  lha: "lzh", txz: "xz", tbz2: "bz2", tbz: "bz2", vcard: "vcf", ical: "ics", cap: "pcap",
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
  // Older formats, from Windows, DOS, phones, camcorders…
  wmv: "video/x-ms-wmv", flv: "video/x-flv", "3gp": "video/3gpp", mpg: "video/mpeg", ts: "video/mp2t", ogv: "video/ogg",
  rm: "application/vnd.rn-realmedia", mxf: "application/mxf", dv: "video/x-dv",
  wma: "audio/x-ms-wma", aiff: "audio/aiff", au: "audio/basic", amr: "audio/amr", ac3: "audio/ac3", mp2: "audio/mpeg",
  caf: "audio/x-caf", voc: "audio/x-voc", mka: "audio/x-matroska", ape: "audio/x-ape", wv: "audio/x-wavpack", dts: "audio/vnd.dts",
  psd: "image/vnd.adobe.photoshop", tga: "image/x-tga", pcx: "image/x-pcx", ppm: "image/x-portable-pixmap",
  jp2: "image/jp2", dds: "image/vnd-ms.dds", qoi: "image/qoi", sgi: "image/sgi",
  docm: "application/vnd.ms-word.document.macroenabled.12", xlsm: "application/vnd.ms-excel.sheet.macroenabled.12",
  xlsb: "application/vnd.ms-excel.sheet.binary.macroenabled.12", pptm: "application/vnd.ms-powerpoint.presentation.macroenabled.12",
  ppsx: "application/vnd.openxmlformats-officedocument.presentationml.slideshow", pps: "application/vnd.ms-powerpoint",
  wpd: "application/vnd.wordperfect", wps: "application/vnd.ms-works", lwp: "application/vnd.lotus-wordpro", abw: "application/x-abiword",
  sxw: "application/vnd.sun.xml.writer", sxc: "application/vnd.sun.xml.calc", sxi: "application/vnd.sun.xml.impress",
  pub: "application/x-mspublisher", vsd: "application/vnd.visio", vsdx: "application/vnd.ms-visio.drawing.main+xml",
  dbf: "application/x-dbf", slk: "application/x-sylk",
  iso: "application/x-iso9660-image", cab: "application/vnd.ms-cab-compressed", lzh: "application/x-lzh-compressed",
  xz: "application/x-xz", bz2: "application/x-bzip2", zst: "application/zstd", cpio: "application/x-cpio",
  pcap: "application/vnd.tcpdump.pcap", pcapng: "application/x-pcapng", vcf: "text/vcard", ics: "text/calendar",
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
const ZIP_BASED = new Set([
  "docx", "xlsx", "pptx", "odt", "ods", "odp", "epub", "docm", "xlsm", "xlsb", "pptm", "ppsx", "sxw", "sxc", "sxi", "vsdx",
]);

/** Formats stored in an OLE container (Office 97–2003 and its contemporaries): same. */
const OLE_BASED = new Set(["doc", "xls", "ppt", "pps", "wps", "pub", "vsd"]);

/** Formats stored in an ISO media ("ftyp") box: the brand says which one. */
function isoMediaFormat(brand: string, ext: string): string {
  if (["heic", "heix", "mif1", "msf1"].includes(brand)) return "heic";
  if (brand === "avif" || brand === "avis") return "avif";
  if (brand === "qt  ") return "mov";
  if (brand.startsWith("M4A")) return "m4a";
  if (brand.startsWith("3g")) return "3gp";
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
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return ext === "mkv" || ext === "mka" ? ext : "webm";
  if (ascii(bytes, 0, 4) === "OggS") return ext === "opus" || ext === "ogv" ? ext : "ogg";
  if (ascii(bytes, 0, 4) === "fLaC") return "flac";
  if (ascii(bytes, 0, 3) === "ID3" || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe6) === 0xe2)) return "mp3";
  if (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xf6) === 0xf0) return "aac"; // ADTS
  if (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe6) === 0xe4) return "mp2"; // MPEG audio, layer II
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])) {
    return ZIP_BASED.has(ext) ? ext : "zip";
  }
  if (startsWith(bytes, [0x1f, 0x8b])) return ext === "tar.gz" ? "tar.gz" : "gz";
  if (ascii(bytes, 257, 262) === "ustar") return "tar";
  if (startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return "7z";
  if (ascii(bytes, 0, 21) === "age-encryption.org/v1") return "age";
  if (ascii(bytes, 0, 4) === "Rar!") return "rar";
  if (ascii(bytes, 0, 2) === "BM") return "bmp";
  if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])) return "tiff";
  if (startsWith(bytes, [0x00, 0x00, 0x01, 0x00])) return "ico";
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) return OLE_BASED.has(ext) ? ext : "doc";
  if (ascii(bytes, 0, 5) === "{\\rtf") return "rtf";
  const older = detectOlderSignature(bytes, ext);
  if (older) return older;
  // Text formats have no signature, except SVG which is recognisable XML.
  const start = new TextDecoder().decode(bytes).trimStart().slice(0, 300).toLowerCase();
  if (start.startsWith("<svg") || ((start.startsWith("<?xml") || start.startsWith("<!--")) && start.includes("<svg"))) return "svg";
  return undefined;
}

/** The older formats: media of Windows, phones and camcorders, images, archives, network captures. */
function detectOlderSignature(bytes: Uint8Array, ext: string): string | undefined {
  if (startsWith(bytes, [0x30, 0x26, 0xb2, 0x75])) return ext === "wma" ? "wma" : "wmv"; // ASF, sound or video
  if (startsWith(bytes, [0x00, 0x00, 0x01, 0xba]) || startsWith(bytes, [0x00, 0x00, 0x01, 0xb3])) return "mpg";
  // MPEG transport stream: a 0x47 every 188 bytes; camcorders (.mts) put a 4-byte time code before each packet.
  if (bytes[0] === 0x47 && bytes[188] === 0x47 && bytes[376] === 0x47) return "ts";
  if (bytes[4] === 0x47 && bytes[196] === 0x47 && bytes[388] === 0x47) return "ts";
  if (startsWith(bytes, [0x0b, 0x77])) return "ac3";
  if (startsWith(bytes, [0x7f, 0xfe, 0x80, 0x01])) return "dts";
  if (ascii(bytes, 0, 4) === "FORM" && ["AIFF", "AIFC"].includes(ascii(bytes, 8, 12))) return "aiff";
  if (startsWith(bytes, [0x0a]) && bytes[2] === 1 && bytes[1]! <= 5 && ext === "pcx") return "pcx";
  if (/^P[1-7]\s/.test(ascii(bytes, 0, 3)) && ext === "ppm") return "ppm";
  if (startsWith(bytes, [0x01, 0xda]) && ext === "sgi") return "sgi";
  if (startsWith(bytes, [0x00, 0x00, 0x00, 0x0c, 0x6a, 0x50, 0x20, 0x20]) || startsWith(bytes, [0xff, 0x4f, 0xff, 0x51])) return "jp2";
  if (startsWith(bytes, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])) return "xz";
  if (startsWith(bytes, [0x28, 0xb5, 0x2f, 0xfd])) return "zst";
  if (startsWith(bytes, [0xff, 0x57, 0x50, 0x43])) return "wpd";
  if (/^-lh.-$/.test(ascii(bytes, 2, 7))) return "lzh";
  if (startsWith(bytes, [0x0a, 0x0d, 0x0d, 0x0a])) return "pcapng";
  // Classic captures: either byte order, times in micro- or nanoseconds.
  if ([[0xd4, 0xc3, 0xb2, 0xa1], [0xa1, 0xb2, 0xc3, 0xd4], [0x4d, 0x3c, 0xb2, 0xa1], [0xa1, 0xb2, 0x3c, 0x4d]].some((magic) => startsWith(bytes, magic))) return "pcap";
  return Object.entries(OLDER_TEXT_SIGNATURES).find(([signature]) => ascii(bytes, 0, signature.length) === signature)?.[1];
}

/** Formats whose first bytes are readable. */
const OLDER_TEXT_SIGNATURES: Record<string, string> = {
  "FLV": "flv", ".RMF": "rm", ".snd": "au", "#!AMR": "amr", "caff": "caf", "Creative Voice File": "voc", "MAC ": "ape", "wvpk": "wv",
  "8BPS": "psd", "DDS ": "dds", "qoif": "qoi", "MSCF": "cab", "BZh": "bz2", "070701": "cpio",
};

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
const TEXT_FORMATS = new Set(["txt", "md", "html", "csv", "json", "xml", "yaml", "toml", "sql", "srt", "vtt", "ass", "vcf", "ics", "abw", "slk"]);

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
