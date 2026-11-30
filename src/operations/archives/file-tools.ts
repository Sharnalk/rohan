import { baseName, detectFile, extensionOf, formatBytes } from "../../files/detect";
import { forEachChunk } from "../../files/stream";
import { type FileOperation, numberOption, OperationError, stringOption } from "../types";

export const checksum: FileOperation = {
  kind: "file",
  id: "checksum",
  name: "Somme de contrôle",
  description: "MD5, SHA-1, SHA-256, SHA-512 ou CRC32 de fichiers de toute taille, lus morceau par morceau.",
  category: "archives",
  aliases: ["file hash", "sha256 file", "md5 file", "verify download", "crc32", "integrity"],
  inputs: ["*"],
  outputs: ["txt"],
  runtime: "worker",
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "algorithm",
      label: "Algorithme",
      default: "sha256",
      choices: [
        { value: "sha256", label: "SHA-256" },
        { value: "sha512", label: "SHA-512" },
        { value: "sha1", label: "SHA-1" },
        { value: "md5", label: "MD5" },
        { value: "crc32", label: "CRC32" },
      ],
    },
    { kind: "text", key: "expected", label: "Valeur attendue (facultatif)", default: "", placeholder: "Collez la somme publiée pour comparer" },
  ],
  async run([file], options, { signal, progress }) {
    const hashes = await import("hash-wasm");
    const algorithm = stringOption(options, "algorithm");
    const factories = { md5: hashes.createMD5, sha1: hashes.createSHA1, sha256: hashes.createSHA256, sha512: hashes.createSHA512, crc32: () => hashes.createCRC32() };
    const create = factories[algorithm as keyof typeof factories];
    if (!create) throw new OperationError(`Algorithme inconnu « ${algorithm} ».`);
    const hasher = await create();
    hasher.init();
    let read = 0;
    await forEachChunk(file!, (chunk) => {
      hasher.update(chunk);
      read += chunk.length;
      progress(file!.size ? read / file!.size : undefined);
    }, signal);
    const digest = hasher.digest("hex");
    const expected = stringOption(options, "expected").trim().toLowerCase();
    // Same line format as sha256sum, so that `sha256sum -c` can check it.
    let report = `${digest}  ${file!.name}\n`;
    if (expected) report += expected === digest ? "IDENTIQUE : le fichier correspond à la valeur attendue.\n" : "DIFFÉRENT : le fichier ne correspond pas à la valeur attendue.\n";
    return [{ name: `${file!.name}.${algorithm}`, blob: new Blob([report], { type: "text/plain" }) }];
  },
};

export const fileInfo: FileOperation = {
  kind: "file",
  id: "file-info",
  name: "Type de fichier",
  description: "Le vrai type d'un fichier (d'après son contenu, pas son nom), son type MIME, sa taille et sa date.",
  category: "archives",
  aliases: ["mime type", "file type", "what is this file", "detect format", "magic bytes"],
  inputs: ["*"],
  outputs: ["json"],
  runtime: "worker",
  batch: "each",
  fields: [],
  async run([file]) {
    const detected = await detectFile(file!);
    const report = {
      name: file!.name,
      size: `${formatBytes(file!.size)} (${file!.size.toLocaleString("en-US")} bytes)`,
      detectedFormat: detected.format,
      detectedMime: detected.mime,
      detectedFrom: detected.source === "signature" ? "content" : detected.source === "extension" ? "name only" : "unknown",
      declaredMime: file!.type || "(none)",
      extensionMatches: extensionOf(file!.name) === detected.format,
      lastModified: new Date(file!.lastModified).toISOString(),
    };
    return [{ name: `${baseName(file!.name)}.info.json`, blob: new Blob([JSON.stringify(report, null, 2) + "\n"], { type: "application/json" }) }];
  },
};

export const fileCompare = {
  kind: "file",
  id: "file-compare",
  name: "Comparer deux fichiers",
  description: "Savoir si deux fichiers sont identiques, et où ils commencent à différer.",
  category: "archives",
  aliases: ["file diff", "binary compare", "identical files", "same file"],
  inputs: ["*"],
  outputs: ["txt"],
  runtime: "worker",
  batch: "all",
  minFiles: 2,
  maxFiles: 2,
  fields: [],
  async run([first, second], _options, { signal, progress }) {
    const lines = [`A: ${first!.name} (${first!.size.toLocaleString("fr-FR")} octets)`, `B: ${second!.name} (${second!.size.toLocaleString("fr-FR")} octets)`, ""];
    // Read both in the same 4 MB windows until a byte differs.
    const window = 4 * 1024 * 1024;
    const length = Math.min(first!.size, second!.size);
    let difference = -1;
    for (let offset = 0; offset < length && difference < 0; offset += window) {
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      progress(offset / length);
      const [a, b] = await Promise.all([first!, second!].map(async (file) => new Uint8Array(await file.slice(offset, offset + window).arrayBuffer())));
      for (let index = 0; index < a!.length; index++) {
        if (a![index] !== b![index]) {
          difference = offset + index;
          break;
        }
      }
    }
    if (difference < 0 && first!.size === second!.size) lines.push("IDENTIQUES : les deux fichiers ont exactement les mêmes octets.");
    else if (difference < 0) lines.push(`DIFFÉRENTS : même début, mais un fichier est plus long (identiques sur les ${length.toLocaleString("fr-FR")} premiers octets).`);
    else lines.push(`DIFFÉRENTS : première différence à l'octet ${difference.toLocaleString("fr-FR")} (0x${difference.toString(16)}).`);
    return [{ name: "comparaison.txt", blob: new Blob([lines.join("\n") + "\n"], { type: "text/plain" }) }];
  },
} satisfies FileOperation;

export const batchRename: FileOperation = {
  kind: "file",
  id: "batch-rename",
  name: "Renommer des fichiers",
  description: "Renommer de nombreux fichiers avec un modèle : {name}, {n} (numéro), {ext}, {date}.",
  category: "archives",
  aliases: ["rename files", "bulk rename", "sequential names", "renumber"],
  inputs: ["*"],
  outputs: ["*"],
  runtime: "worker",
  batch: "all",
  fields: [
    { kind: "text", key: "pattern", label: "Modèle", default: "{name}-{n}", help: "{name} nom d'origine · {n} numéro · {date} date du jour · l'extension est gardée." },
    { kind: "number", key: "start", label: "Premier numéro", default: 1, min: 0 },
    { kind: "number", key: "digits", label: "Chiffres", default: 3, min: 1, max: 8, help: "3 → 001, 002…" },
  ],
  validate(_files, options) {
    if (!stringOption(options, "pattern").includes("{n}") && !stringOption(options, "pattern").includes("{name}")) {
      return "Le modèle doit contenir {n} ou {name}, sinon tous les fichiers auraient le même nom.";
    }
  },
  async run(files, options) {
    const pattern = stringOption(options, "pattern");
    const start = numberOption(options, "start");
    const digits = numberOption(options, "digits");
    const date = new Date().toISOString().slice(0, 10);
    return files.map((file, index) => {
      const ext = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")) : "";
      const name = pattern
        .replaceAll("{name}", baseName(file.name))
        .replaceAll("{n}", String(start + index).padStart(digits, "0"))
        .replaceAll("{date}", date)
        .replaceAll("{ext}", ext.slice(1))
        .replace(/[\\/:*?"<>|]/g, "_");
      return { name: name + ext, blob: file };
    });
  },
};
