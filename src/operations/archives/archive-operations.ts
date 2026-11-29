import { baseName, detectFile, extensionOf } from "../../files/detect";
import { transformBlob } from "../../files/stream";
import { type FileOperation, numberOption, OperationError, type OutputFile, stringOption, throwIfAborted } from "../types";
import { safeEntryPath } from "./safe-path";
import { readTar, writeTar } from "./tar";
import { LIMITS, unzipFile, zipFiles } from "./zip";

export const archiveCreate: FileOperation = {
  kind: "file",
  id: "archive-create",
  name: "Create archive",
  description: "Pack files into a ZIP, TAR or TAR.GZ archive.",
  category: "archives",
  aliases: ["zip files", "make zip", "compress files", "tar", "tar.gz", "tgz", "archive"],
  inputs: ["*"],
  outputs: ["zip", "tar", "tar.gz"],
  runtime: "worker",
  batch: "all",
  fields: [
    {
      kind: "select",
      key: "format",
      label: "Format",
      default: "zip",
      choices: [
        { value: "zip", label: "ZIP" },
        { value: "tar.gz", label: "TAR.GZ" },
        { value: "tar", label: "TAR (no compression)" },
      ],
    },
    { kind: "text", key: "name", label: "Archive name", default: "archive" },
    { kind: "number", key: "level", label: "Compression (ZIP)", default: 6, min: 0, max: 9, help: "0 = store only, 9 = smallest." },
  ],
  async run(files, options, { signal, progress }) {
    const format = stringOption(options, "format");
    const name = `${stringOption(options, "name").trim().replace(/[\\/:*?"<>|]/g, "_") || "archive"}.${format}`;
    progress(undefined, "Packing");
    const entries = files.map((file) => ({ name: file.name, blob: file as Blob, lastModified: file.lastModified }));
    if (format === "zip") return [{ name, blob: await zipFiles(entries, numberOption(options, "level"), signal) }];
    const tar = writeTar(entries);
    return [{ name, blob: format === "tar" ? tar : await transformBlob(tar, new CompressionStream("gzip"), "application/gzip") }];
  },
};

export const archiveExtract: FileOperation = {
  kind: "file",
  id: "archive-extract",
  name: "Extract archive",
  description: "Open ZIP, TAR, TAR.GZ and GZ files. Unsafe paths are skipped, zip bombs stopped.",
  category: "archives",
  aliases: ["unzip", "extract zip", "open zip", "untar", "decompress", "unpack"],
  inputs: ["zip", "tar", "tar.gz", "gz"],
  outputs: ["*"],
  runtime: "worker",
  batch: "each",
  fields: [],
  async run([file], _options, { signal, progress }) {
    const { format } = await detectFile(file!);
    progress(undefined, "Extracting");
    let outputs: OutputFile[];
    let skipped: string[] = [];

    if (format === "zip") {
      ({ files: outputs, skipped } = await unzipFile(file!, signal));
    } else if (format === "gz" && extensionOf(file!.name) !== "tar.gz") {
      // A single gzipped file: "notes.txt.gz" → "notes.txt". It may also be a tar inside a .gz.
      const inflated = await transformBlob(file!, new DecompressionStream("gzip"));
      const head = new Uint8Array(await inflated.slice(257, 262).arrayBuffer());
      if (String.fromCharCode(...head) !== "ustar") return [{ name: baseName(file!.name) || "file", blob: inflated }];
      outputs = await tarFiles(inflated, skipped, signal);
    } else if (format === "gz" || format === "tar.gz" || format === "tar") {
      const tar = format === "tar" ? file! : await transformBlob(file!, new DecompressionStream("gzip"));
      outputs = await tarFiles(tar, skipped, signal);
    } else {
      throw new OperationError("This is not a ZIP, TAR or GZ archive.");
    }

    if (outputs.length === 0 && skipped.length === 0) throw new OperationError("This archive is empty.");
    if (skipped.length > 0) {
      const report = `Skipped ${skipped.length} entr${skipped.length === 1 ? "y" : "ies"} with an unsafe path:\n${skipped.join("\n")}\n`;
      outputs.push({ name: "_skipped-entries.txt", blob: new Blob([report], { type: "text/plain" }) });
    }
    return outputs;
  },
};

async function tarFiles(tar: Blob, skipped: string[], signal: AbortSignal): Promise<OutputFile[]> {
  const files: OutputFile[] = [];
  for (const entry of await readTar(tar)) {
    throwIfAborted(signal);
    const path = safeEntryPath(entry.path);
    if (!path) skipped.push(entry.path);
    else files.push({ name: path, blob: entry.blob });
    if (files.length > LIMITS.maxEntries) throw new OperationError(`This archive has more than ${LIMITS.maxEntries} files.`);
  }
  return files;
}

export const gzip: FileOperation = {
  kind: "file",
  id: "gzip",
  name: "GZIP a file",
  description: "Compress a single file to .gz, the way servers and Unix tools do.",
  category: "archives",
  aliases: ["gz", "gzip file", "compress file"],
  inputs: ["*"],
  outputs: ["gz"],
  runtime: "worker",
  batch: "each",
  fields: [],
  async run([file]) {
    return [{ name: `${file!.name}.gz`, blob: await transformBlob(file!, new CompressionStream("gzip"), "application/gzip") }];
  },
};
