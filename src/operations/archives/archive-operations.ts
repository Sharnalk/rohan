import { baseName, detectFile, extensionOf } from "../../files/detect";
import { transformBlob } from "../../files/stream";
import { runOnServer } from "../../server/client";
import { type FileOperation, numberOption, OperationError, type OutputFile, stringOption, throwIfAborted } from "../types";
import { safeEntryPath } from "./safe-path";
import { readTar, writeTar } from "./tar";
import { LIMITS, unzipFile, zipFiles } from "./zip";

export const archiveCreate: FileOperation = {
  kind: "file",
  id: "archive-create",
  name: "Créer une archive",
  description: "Regrouper des fichiers dans une archive ZIP, TAR ou TAR.GZ.",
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
        { value: "tar", label: "TAR (sans compression)" },
      ],
    },
    { kind: "text", key: "name", label: "Nom de l'archive", default: "archive" },
    { kind: "number", key: "level", label: "Compression (ZIP)", default: 6, min: 0, max: 9, help: "0 = sans compression, 9 = le plus petit." },
  ],
  async run(files, options, { signal, progress }) {
    const format = stringOption(options, "format");
    const name = `${stringOption(options, "name").trim().replace(/[\\/:*?"<>|]/g, "_") || "archive"}.${format}`;
    progress(undefined, "Compression");
    const entries = files.map((file) => ({ name: file.name, blob: file as Blob, lastModified: file.lastModified }));
    if (format === "zip") return [{ name, blob: await zipFiles(entries, numberOption(options, "level"), signal) }];
    const tar = writeTar(entries);
    return [{ name, blob: format === "tar" ? tar : await transformBlob(tar, new CompressionStream("gzip"), "application/gzip") }];
  },
};

export const archiveExtract: FileOperation = {
  kind: "file",
  id: "archive-extract",
  name: "Extraire une archive",
  description: "Ouvrir les fichiers ZIP, TAR, TAR.GZ et GZ. Les chemins dangereux sont ignorés, les bombes zip arrêtées.",
  category: "archives",
  aliases: ["unzip", "extract zip", "open zip", "untar", "decompress", "unpack"],
  inputs: ["zip", "tar", "tar.gz", "gz"],
  outputs: ["*"],
  runtime: "worker",
  batch: "each",
  fields: [],
  async run([file], _options, { signal, progress }) {
    const { format } = await detectFile(file!);
    progress(undefined, "Extraction");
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
      throw new OperationError("Ce n'est pas une archive ZIP, TAR ou GZ.");
    }

    if (outputs.length === 0 && skipped.length === 0) throw new OperationError("Cette archive est vide.");
    if (skipped.length > 0) {
      const report = `${skipped.length} élément${skipped.length === 1 ? "" : "s"} ignoré${skipped.length === 1 ? "" : "s"}, au chemin dangereux :\n${skipped.join("\n")}\n`;
      outputs.push({ name: "_elements-ignores.txt", blob: new Blob([report], { type: "text/plain" }) });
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
    if (files.length > LIMITS.maxEntries) throw new OperationError(`Cette archive contient plus de ${LIMITS.maxEntries} fichiers.`);
  }
  return files;
}

export const archiveToZip: FileOperation = {
  kind: "file",
  id: "archive-to-zip",
  name: "Archive en ZIP",
  description: "Convertir une archive 7Z, RAR, ISO, CAB, LZH, TAR.XZ, TAR.BZ2, ZST ou CPIO en ZIP, que tous les systèmes ouvrent.",
  category: "archives",
  aliases: ["7z to zip", "rar to zip", "open rar", "open 7z", "extract rar", "unrar", "iso to zip", "cab", "lzh"],
  inputs: ["7z", "rar", "iso", "cab", "lzh", "xz", "bz2", "zst", "cpio"],
  outputs: ["zip"],
  runtime: "server",
  batch: "each",
  fields: [],
  async run([file], _options, context) {
    return [await runOnServer("archive-to-zip", file!, {}, context, `${baseName(file!.name)}.zip`)];
  },
};

export const gzip: FileOperation = {
  kind: "file",
  id: "gzip",
  name: "Compresser en GZIP",
  description: "Compresser un fichier en .gz, comme les serveurs et les outils Unix.",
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
