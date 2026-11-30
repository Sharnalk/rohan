import { forEachChunk } from "../../files/stream";
import { OperationError, type OutputFile } from "../types";
import { safeEntryPath, uniqueNames } from "./safe-path";

/** Extraction limits: protection against "zip bombs" (a few KB that inflate to terabytes). */
export const LIMITS = { maxEntries: 10_000, maxTotalBytes: 2 * 1024 ** 3, maxRatio: 1000 };

/** Builds a ZIP from files, read chunk by chunk (fflate streaming). `level` 0 stores without compressing. */
export async function zipFiles(files: OutputFile[], level = 6, signal?: AbortSignal): Promise<Blob> {
  const { Zip, ZipDeflate, ZipPassThrough } = await import("fflate");
  const parts: Uint8Array[] = [];
  let failure: Error | undefined;
  const zip = new Zip((error, chunk) => {
    if (error) failure = error;
    else parts.push(chunk);
  });

  const names = uniqueNames(files.map((file) => file.name));
  for (const [index, file] of files.entries()) {
    const entry = level === 0 ? new ZipPassThrough(names[index]!) : new ZipDeflate(names[index]!, { level: level as 1 });
    zip.add(entry);
    let pending: Uint8Array | undefined;
    // The last chunk must be pushed with final = true: keep one chunk behind.
    await forEachChunk(file.blob, (chunk) => {
      if (pending) entry.push(pending);
      pending = chunk;
    }, signal);
    entry.push(pending ?? new Uint8Array(0), true);
    if (failure) throw failure;
  }
  zip.end();
  if (failure) throw failure;
  return new Blob(parts as Uint8Array<ArrayBuffer>[], { type: "application/zip" });
}

/**
 * Extracts a ZIP, chunk by chunk, with safe paths and size limits.
 * Returns the files, and the names of the entries skipped because their path was unsafe.
 */
export async function unzipFile(file: Blob, signal?: AbortSignal): Promise<{ files: OutputFile[]; skipped: string[] }> {
  const { Unzip, UnzipInflate } = await import("fflate");
  const files: OutputFile[] = [];
  const skipped: string[] = [];
  let total = 0;
  let entries = 0;
  let failure: Error | undefined;
  const limit = Math.min(LIMITS.maxTotalBytes, Math.max(100 * 1024 ** 2, file.size * LIMITS.maxRatio));

  const unzip = new Unzip((entry) => {
    if (entry.name.endsWith("/")) return; // folder
    const path = safeEntryPath(entry.name);
    if (!path) {
      skipped.push(entry.name);
      return;
    }
    if (++entries > LIMITS.maxEntries) {
      failure ??= new OperationError(`Cette archive contient plus de ${LIMITS.maxEntries} fichiers.`);
      return;
    }
    const chunks: Uint8Array[] = [];
    entry.ondata = (error, chunk, final) => {
      if (error) {
        failure ??= new OperationError(`Impossible d'extraire ${path} : ${error.message}`);
        return;
      }
      total += chunk.length;
      if (total > limit) {
        failure ??= new OperationError("Cette archive se décompresse en une taille suspecte (bombe zip ?) : extraction arrêtée.");
        entry.terminate();
        return;
      }
      chunks.push(chunk);
      if (final) files.push({ name: path, blob: new Blob(chunks as Uint8Array<ArrayBuffer>[]) });
    };
    entry.start();
  });
  unzip.register(UnzipInflate);

  await forEachChunk(file, (chunk) => {
    if (failure) throw failure;
    unzip.push(chunk);
  }, signal);
  unzip.push(new Uint8Array(0), true);
  if (failure) throw failure;
  return { files, skipped };
}
