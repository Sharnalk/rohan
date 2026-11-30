import { OperationError } from "../types";

/**
 * Removes the metadata of JPEG and PNG files without re-encoding them: the pixels stay byte for byte the same.
 * JPEG: drops the APP1 (EXIF, XMP), APP13 (IPTC) and COM segments; keeps APP0 (JFIF) and APP2 (color profile).
 * PNG: drops the text, EXIF and time chunks; keeps the color profile.
 */

const JPEG_DROPPED = new Set([0xe1, 0xed, 0xfe]);
const PNG_DROPPED = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);

export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new OperationError("Ce n'est pas un fichier JPEG.");
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) throw new OperationError("Ce JPEG est endommagé.");
    const marker = bytes[offset + 1]!;
    // Start of scan: the image data runs to the end, it is copied as is.
    if (marker === 0xda) {
      parts.push(bytes.subarray(offset));
      break;
    }
    const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    const end = offset + 2 + length;
    if (end > bytes.length) throw new OperationError("Ce JPEG est endommagé.");
    if (!JPEG_DROPPED.has(marker)) parts.push(bytes.subarray(offset, end));
    offset = end;
  }
  return concat(parts);
}

export function stripPngMetadata(bytes: Uint8Array): Uint8Array {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!signature.every((byte, index) => bytes[index] === byte)) throw new OperationError("Ce n'est pas un fichier PNG.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const end = offset + 12 + length;
    if (end > bytes.length) throw new OperationError("Ce PNG est endommagé.");
    if (!PNG_DROPPED.has(type)) parts.push(bytes.subarray(offset, end));
    offset = end;
    if (type === "IEND") break;
  }
  return concat(parts);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}
