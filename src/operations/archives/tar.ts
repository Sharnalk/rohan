import { OperationError } from "../types";

/**
 * TAR reading and writing (ustar, with the pax and GNU extensions for long names).
 * Entries are slices of the Blob: their content is never copied in memory.
 */

const BLOCK = 512;

export interface TarEntry {
  path: string;
  blob: Blob;
}

function readString(bytes: Uint8Array, start: number, length: number): string {
  const field = bytes.subarray(start, start + length);
  const end = field.indexOf(0);
  return new TextDecoder().decode(end >= 0 ? field.subarray(0, end) : field);
}

/** Sizes are octal text, or big-endian binary when the first byte has its high bit set (files over 8 GB). */
function readSize(bytes: Uint8Array): number {
  if ((bytes[124]! & 0x80) !== 0) {
    let size = 0;
    for (let index = 125; index < 136; index++) size = size * 256 + bytes[index]!;
    return size;
  }
  const text = readString(bytes, 124, 12).trim();
  const size = parseInt(text || "0", 8);
  if (!Number.isFinite(size)) throw new OperationError("Cette archive TAR est endommagée.");
  return size;
}

function checksumOk(header: Uint8Array): boolean {
  const stored = parseInt(readString(header, 148, 8).trim(), 8);
  let sum = 0;
  for (let index = 0; index < BLOCK; index++) sum += index >= 148 && index < 156 ? 32 : header[index]!;
  return sum === stored;
}

export async function readTar(blob: Blob, onEntry?: (entry: TarEntry) => void): Promise<TarEntry[]> {
  const entries: TarEntry[] = [];
  let offset = 0;
  let longName: string | undefined;

  while (offset + BLOCK <= blob.size) {
    const header = new Uint8Array(await blob.slice(offset, offset + BLOCK).arrayBuffer());
    if (header.every((byte) => byte === 0)) break; // end of archive
    if (!checksumOk(header)) throw new OperationError("Ce n'est pas une archive TAR, ou elle est endommagée.");

    const size = readSize(header);
    const type = String.fromCharCode(header[156]!);
    const dataStart = offset + BLOCK;
    const data = blob.slice(dataStart, dataStart + size);
    offset = dataStart + Math.ceil(size / BLOCK) * BLOCK;

    if (type === "x") {
      // pax extended header: "<length> path=<name>\n" records.
      const text = await data.text();
      longName = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(text)?.[1] ?? longName;
      continue;
    }
    if (type === "L") {
      longName = (await data.text()).replace(/\0+$/, "");
      continue;
    }
    if (type === "g") continue; // global pax header

    const prefix = readString(header, 257, 6).startsWith("ustar") ? readString(header, 345, 155) : "";
    const path = longName ?? (prefix ? `${prefix}/${readString(header, 0, 100)}` : readString(header, 0, 100));
    longName = undefined;
    if (type === "0" || type === "\0" || type === "7") {
      const entry = { path, blob: data };
      onEntry?.(entry);
      entries.push(entry);
    }
    // Directories, links and devices are skipped: only files are extracted.
  }
  return entries;
}

function writeOctal(header: Uint8Array, value: number, start: number, length: number): void {
  const text = value.toString(8).padStart(length - 1, "0");
  header.set(new TextEncoder().encode(text), start);
}

function header(name: string, size: number, type: string, mtime: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(BLOCK);
  bytes.set(new TextEncoder().encode(name).subarray(0, 100), 0);
  writeOctal(bytes, type === "5" ? 0o755 : 0o644, 100, 8);
  writeOctal(bytes, 0, 108, 8);
  writeOctal(bytes, 0, 116, 8);
  writeOctal(bytes, size, 124, 12);
  writeOctal(bytes, Math.floor(mtime / 1000), 136, 12);
  bytes.set(new TextEncoder().encode("        "), 148); // checksum is computed with spaces in its place
  bytes[156] = type.charCodeAt(0);
  bytes.set(new TextEncoder().encode("ustar\u000000"), 257);
  let sum = 0;
  for (const byte of bytes) sum += byte;
  writeOctal(bytes, sum, 148, 7);
  return bytes;
}

/** Builds a TAR archive. Names longer than 100 bytes get a pax header. */
export function writeTar(files: { name: string; blob: Blob; lastModified?: number }[]): Blob {
  const parts: BlobPart[] = [];
  const pad = (size: number) => {
    const rest = size % BLOCK;
    if (rest) parts.push(new Uint8Array(BLOCK - rest));
  };
  for (const file of files) {
    const mtime = file.lastModified ?? Date.now();
    if (new TextEncoder().encode(file.name).length > 100) {
      const body = `path=${file.name}\n`;
      const bodyLength = new TextEncoder().encode(body).length;
      // The record length counts its own digits: iterate until it is stable.
      let length = bodyLength + 2;
      while (String(length).length + 1 + bodyLength !== length) length = String(length).length + 1 + bodyLength;
      const record = new TextEncoder().encode(`${length} ${body}`);
      parts.push(header("PaxHeader", record.length, "x", mtime), record);
      pad(record.length);
    }
    parts.push(header(file.name, file.blob.size, "0", mtime), file.blob);
    pad(file.blob.size);
  }
  parts.push(new Uint8Array(BLOCK * 2));
  return new Blob(parts, { type: "application/x-tar" });
}
