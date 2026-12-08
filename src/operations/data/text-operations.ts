import { booleanOption, OperationError, type Options, stringOption, type TextOperation } from "../types";
import { csvToObjects, parseCsv, writeCsv } from "./csv";
import { formatXml } from "./xml";

/** Developer tools: text in, text out, as you type. Everything runs in this page. */

type TextOperationSpec = Omit<TextOperation, "kind" | "category">;

function textOperation(spec: TextOperationSpec): TextOperation {
  return { kind: "text", category: "data", ...spec };
}

const indentField = {
  kind: "select" as const,
  key: "indent",
  label: "Indentation",
  default: "2",
  choices: [
    { value: "2", label: "2 espaces" },
    { value: "4", label: "4 espaces" },
    { value: "tab", label: "Tabulation" },
    { value: "minify", label: "Minifier" },
  ],
};

function indentOf(options: Options): string {
  const indent = stringOption(options, "indent");
  return indent === "tab" ? "\t" : indent === "minify" ? "" : " ".repeat(Number(indent) || 2);
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys((value as Record<string, unknown>)[key])]));
  }
  return value;
}

/** JSON.parse, with the line and column of the error instead of a character offset. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const position = Number(/position (\d+)/.exec(message)?.[1]);
    if (Number.isFinite(position)) {
      const before = text.slice(0, position).split("\n");
      throw new OperationError(`JSON invalide ligne ${before.length}, colonne ${before.at(-1)!.length + 1} : ${message.replace(/ in JSON at position \d+.*$/, "")}.`);
    }
    throw new OperationError(`JSON invalide : ${message}`);
  }
}

export const jsonFormat = textOperation({
  id: "json-format",
  name: "Formater du JSON",
  description: "Valider, indenter, minifier et trier du JSON. Les erreurs donnent la ligne et la colonne.",
  aliases: ["valider json", "formater json", "json validator", "pretty print json", "beautify json", "minify json", "json lint"],
  inputLabel: "JSON",
  fields: [indentField, { kind: "boolean", key: "sort", label: "Trier les clés", default: false }],
  outputName: () => "formatted.json",
  async run(input, options) {
    const value = parseJson(input);
    return JSON.stringify(booleanOption(options, "sort") ? sortKeys(value) : value, null, indentOf(options)) + "\n";
  },
});

export const yamlJson = textOperation({
  id: "yaml-json",
  name: "YAML ↔ JSON",
  description: "Convertir du YAML en JSON, ou du JSON en YAML. Valide et reformate aussi le YAML.",
  aliases: ["yaml to json", "json to yaml", "yaml formatter", "yml", "yaml validator"],
  inputLabel: "Entrée",
  fields: [
    {
      kind: "select",
      key: "direction",
      label: "Conversion",
      default: "yaml-json",
      choices: [
        { value: "yaml-json", label: "YAML → JSON" },
        { value: "json-yaml", label: "JSON → YAML" },
        { value: "yaml-yaml", label: "YAML → YAML formaté" },
      ],
    },
  ],
  outputName: (options) => (stringOption(options, "direction") === "yaml-json" ? "converted.json" : "converted.yaml"),
  async run(input, options) {
    const YAML = await import("yaml");
    const direction = stringOption(options, "direction");
    try {
      if (direction === "json-yaml") return YAML.stringify(parseJson(input));
      const value = YAML.parse(input) as unknown;
      return direction === "yaml-yaml" ? YAML.stringify(value) : JSON.stringify(value, null, 2) + "\n";
    } catch (error) {
      if (error instanceof OperationError) throw error;
      throw new OperationError(`YAML invalide : ${error instanceof Error ? error.message : String(error)}`);
    }
  },
});

export const tomlJson = textOperation({
  id: "toml-json",
  name: "TOML ↔ JSON",
  description: "Convertir du TOML en JSON, ou du JSON en TOML.",
  aliases: ["toml to json", "json to toml", "toml formatter", "toml validator"],
  inputLabel: "Entrée",
  fields: [
    {
      kind: "select",
      key: "direction",
      label: "Conversion",
      default: "toml-json",
      choices: [
        { value: "toml-json", label: "TOML → JSON" },
        { value: "json-toml", label: "JSON → TOML" },
        { value: "toml-toml", label: "TOML → TOML formaté" },
      ],
    },
  ],
  outputName: (options) => (stringOption(options, "direction") === "toml-json" ? "converted.json" : "converted.toml"),
  async run(input, options) {
    const TOML = await import("smol-toml");
    const direction = stringOption(options, "direction");
    try {
      if (direction === "json-toml") return TOML.stringify(parseJson(input) as Record<string, unknown>) + "\n";
      const value = TOML.parse(input);
      return direction === "toml-toml" ? TOML.stringify(value) + "\n" : JSON.stringify(value, null, 2) + "\n";
    } catch (error) {
      if (error instanceof OperationError) throw error;
      throw new OperationError(`TOML invalide : ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
    }
  },
});

export const xmlFormat = textOperation({
  id: "xml-format",
  name: "Formater du XML",
  description: "Valider, indenter ou minifier du XML.",
  aliases: ["xml validator", "pretty print xml", "beautify xml", "minify xml"],
  inputLabel: "XML",
  fields: [indentField],
  outputName: () => "formatted.xml",
  async run(input, options) {
    return formatXml(input, indentOf(options));
  },
});

export const csvJson = textOperation({
  id: "csv-json",
  name: "CSV en JSON",
  description: "Transformer un CSV (virgule, point-virgule ou tabulation) en tableau JSON d'objets ou de lignes.",
  aliases: ["csv to json", "csv parser", "tsv to json", "spreadsheet to json"],
  inputLabel: "CSV",
  fields: [
    {
      kind: "select",
      key: "delimiter",
      label: "Séparateur",
      default: "auto",
      choices: [
        { value: "auto", label: "Détecter" },
        { value: ",", label: "Virgule" },
        { value: ";", label: "Point-virgule" },
        { value: "tab", label: "Tabulation" },
      ],
    },
    { kind: "boolean", key: "header", label: "La première ligne contient les en-têtes", default: true },
  ],
  outputName: () => "data.json",
  async run(input, options) {
    const delimiter = stringOption(options, "delimiter");
    const rows = parseCsv(input, delimiter === "auto" ? undefined : delimiter === "tab" ? "\t" : delimiter);
    return JSON.stringify(booleanOption(options, "header") ? csvToObjects(rows) : rows, null, 2) + "\n";
  },
});

export const jsonCsv = textOperation({
  id: "json-csv",
  name: "JSON en CSV",
  description: "Transformer un tableau JSON (d'objets ou de lignes) en CSV. Les colonnes sont l'union des clés.",
  aliases: ["json to csv", "json to excel", "flatten json", "export json"],
  inputLabel: "JSON",
  fields: [
    {
      kind: "select",
      key: "delimiter",
      label: "Séparateur",
      default: ",",
      choices: [
        { value: ",", label: "Virgule" },
        { value: ";", label: "Point-virgule" },
        { value: "tab", label: "Tabulation" },
      ],
    },
  ],
  outputName: () => "data.csv",
  async run(input, options) {
    let data: unknown;
    try {
      data = JSON.parse(input);
    } catch (error) {
      throw new OperationError(`JSON invalide : ${(error as Error).message}`);
    }
    if (!Array.isArray(data)) throw new OperationError("Le JSON doit être un tableau : [ {…}, {…} ] ou [ […], […] ].");
    const cell = (value: unknown) => (value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value));
    const delimiter = stringOption(options, "delimiter") === "tab" ? "	" : stringOption(options, "delimiter");
    if (data.every(Array.isArray)) return writeCsv(data.map((row: unknown[]) => row.map(cell)), delimiter);
    const columns = [...new Set(data.flatMap((row) => (row && typeof row === "object" ? Object.keys(row) : [])))];
    const rows = data.map((row) => columns.map((column) => cell((row as Record<string, unknown>)?.[column])));
    return writeCsv([columns, ...rows], delimiter);
  },
});

/** UTF-8 text ↔ base64, chunked so that large texts do not overflow String.fromCharCode. */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

export function base64ToBytes(text: string): Uint8Array {
  const normalized = text.replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/");
  try {
    return Uint8Array.from(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")), (char) => char.charCodeAt(0));
  } catch {
    throw new OperationError("Ce n'est pas du base64 valide.");
  }
}

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new OperationError("Le résultat décodé n'est pas du texte UTF-8 (c'est peut-être un fichier binaire).");
  }
}

export const base64 = textOperation({
  id: "base64",
  name: "Encoder / décoder en Base64",
  description: "Encoder du texte en base64 (standard ou compatible URL), ou le décoder. Gère l'UTF-8.",
  aliases: ["base64 encoder", "base64 decoder", "b64", "atob", "btoa"],
  inputLabel: "Entrée",
  fields: [
    {
      kind: "select",
      key: "mode",
      label: "Mode",
      default: "encode",
      choices: [
        { value: "encode", label: "Encoder" },
        { value: "decode", label: "Décoder" },
      ],
    },
    { kind: "boolean", key: "urlSafe", label: "Alphabet compatible URL (- et _, sans remplissage)", default: false },
  ],
  outputName: (options) => (stringOption(options, "mode") === "encode" ? "encoded.txt" : "decoded.txt"),
  async run(input, options) {
    if (stringOption(options, "mode") === "decode") return decodeUtf8(base64ToBytes(input));
    const encoded = bytesToBase64(new TextEncoder().encode(input));
    return booleanOption(options, "urlSafe") ? encoded.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : encoded;
  },
});

export const urlEncode = textOperation({
  id: "url-encode",
  name: "Encoder / décoder une URL",
  description: "Encoder du texte pour une URL (pourcentage), ou le décoder.",
  aliases: ["url encoder", "url decoder", "percent encoding", "encodeURIComponent", "urlencode"],
  inputLabel: "Entrée",
  fields: [
    {
      kind: "select",
      key: "mode",
      label: "Mode",
      default: "encode-component",
      choices: [
        { value: "encode-component", label: "Encoder un paramètre (tout)" },
        { value: "encode-url", label: "Encoder une URL complète (garde : / ? & =)" },
        { value: "decode", label: "Décoder" },
      ],
    },
  ],
  outputName: () => "url.txt",
  async run(input, options) {
    const mode = stringOption(options, "mode");
    try {
      if (mode === "decode") return decodeURIComponent(input.replace(/\+/g, " "));
      return mode === "encode-url" ? encodeURI(input) : encodeURIComponent(input);
    } catch {
      throw new OperationError("Ce texte contient une séquence % invalide.");
    }
  },
});

export const jwtDecode = textOperation({
  id: "jwt-decode",
  name: "Décoder un JWT",
  description: "Lire l'en-tête et le contenu d'un JSON Web Token, avec ses dates en clair. La signature n'est pas vérifiée.",
  aliases: ["jwt", "decode token", "json web token", "bearer token"],
  inputLabel: "Token",
  fields: [],
  outputName: () => "token.json",
  async run(input) {
    const parts = input.trim().replace(/^Bearer\s+/i, "").split(".");
    if (parts.length !== 3) throw new OperationError("Un JWT a trois parties séparées par des points.");
    const decode = (part: string, label: string) => {
      try {
        return JSON.parse(decodeUtf8(base64ToBytes(part))) as Record<string, unknown>;
      } catch {
        throw new OperationError(`La partie ${label} n'est pas du JSON base64url valide.`);
      }
    };
    const header = decode(parts[0]!, "en-tête");
    const payload = decode(parts[1]!, "contenu");
    const dates: Record<string, string> = {};
    for (const claim of ["iat", "nbf", "exp"]) {
      const value = payload[claim];
      if (typeof value === "number") dates[claim] = new Date(value * 1000).toISOString();
    }
    if (typeof payload.exp === "number") dates.status = payload.exp * 1000 < Date.now() ? "expiré" : "valide";
    return JSON.stringify({ header, payload, dates, signature: "non vérifiée" }, null, 2) + "\n";
  },
});

export const hashText = textOperation({
  id: "hash-text",
  name: "Générer un hash",
  description: "MD5, SHA-1, SHA-256, SHA-384, SHA-512 et SHA3-256 d'un texte. Pour un fichier : Somme de contrôle.",
  aliases: ["md5", "sha256", "sha1", "sha512", "hash", "digest", "sha3"],
  inputLabel: "Texte",
  fields: [
    {
      kind: "select",
      key: "algorithm",
      label: "Algorithme",
      default: "all",
      choices: [
        { value: "all", label: "Tous" },
        { value: "md5", label: "MD5" },
        { value: "sha1", label: "SHA-1" },
        { value: "sha256", label: "SHA-256" },
        { value: "sha384", label: "SHA-384" },
        { value: "sha512", label: "SHA-512" },
        { value: "sha3", label: "SHA3-256" },
      ],
    },
  ],
  outputName: () => "hash.txt",
  async run(input, options) {
    const hash = await import("hash-wasm");
    const functions = { md5: hash.md5, sha1: hash.sha1, sha256: hash.sha256, sha384: hash.sha384, sha512: hash.sha512, sha3: (data: string) => hash.sha3(data, 256) };
    const algorithm = stringOption(options, "algorithm");
    const chosen = algorithm === "all" ? Object.keys(functions) : [algorithm];
    const lines = await Promise.all(chosen.map(async (name) => {
      const run = functions[name as keyof typeof functions];
      if (!run) throw new OperationError(`Algorithme inconnu « ${name} ».`);
      return algorithm === "all" ? `${name.toUpperCase().padEnd(7)} ${await run(input)}` : await run(input);
    }));
    return lines.join("\n") + "\n";
  },
});

export const sqlFormat = textOperation({
  id: "sql-format",
  name: "Formater du SQL",
  description: "Indenter des requêtes SQL : PostgreSQL, MySQL, SQLite, SQL Server et SQL standard.",
  aliases: ["sql beautifier", "pretty sql", "format query", "postgres", "mysql"],
  inputLabel: "SQL",
  fields: [
    {
      kind: "select",
      key: "language",
      label: "Dialecte",
      default: "sql",
      choices: [
        { value: "sql", label: "SQL standard" },
        { value: "postgresql", label: "PostgreSQL" },
        { value: "mysql", label: "MySQL" },
        { value: "sqlite", label: "SQLite" },
        { value: "transactsql", label: "SQL Server (T-SQL)" },
        { value: "plsql", label: "Oracle PL/SQL" },
      ],
    },
    {
      kind: "select",
      key: "keywordCase",
      label: "Mots-clés",
      default: "upper",
      choices: [
        { value: "upper", label: "MAJUSCULES" },
        { value: "lower", label: "minuscules" },
        { value: "preserve", label: "Tels quels" },
      ],
    },
  ],
  outputName: () => "query.sql",
  async run(input, options) {
    const { format } = await import("sql-formatter");
    try {
      return format(input, {
        language: stringOption(options, "language") as "sql",
        keywordCase: stringOption(options, "keywordCase") as "upper",
      }) + "\n";
    } catch (error) {
      throw new OperationError(`Impossible de formater : ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
    }
  },
});

export const diffCheck = textOperation({
  id: "diff",
  name: "Comparer deux textes",
  description: "Comparer deux textes ligne par ligne : ce qui a été ajouté, supprimé ou gardé.",
  aliases: ["comparer texte", "différences", "compare text", "text diff", "difference", "compare files"],
  inputLabel: "Original",
  secondInputLabel: "Modifié",
  outputSyntax: "diff",
  fields: [{ kind: "boolean", key: "ignoreWhitespace", label: "Ignorer les espaces", default: false }],
  outputName: () => "changes.diff",
  async run(input, options, second = "") {
    const { diffLines } = await import("diff");
    const changes = diffLines(input, second, { ignoreWhitespace: booleanOption(options, "ignoreWhitespace") });
    const lines: string[] = [];
    for (const change of changes) {
      const prefix = change.added ? "+ " : change.removed ? "- " : "  ";
      for (const line of change.value.replace(/\n$/, "").split("\n")) lines.push(prefix + line);
    }
    return lines.join("\n") + "\n";
  },
});

export const markdownHtml = textOperation({
  id: "markdown-html",
  name: "Markdown ↔ HTML",
  description: "Transformer du Markdown en HTML, ou du HTML en Markdown.",
  aliases: ["markdown to html", "html to markdown", "md to html", "html to md", "render markdown"],
  inputLabel: "Entrée",
  fields: [
    {
      kind: "select",
      key: "direction",
      label: "Conversion",
      default: "md-html",
      choices: [
        { value: "md-html", label: "Markdown → HTML" },
        { value: "html-md", label: "HTML → Markdown" },
      ],
    },
  ],
  outputName: (options) => (stringOption(options, "direction") === "md-html" ? "converted.html" : "converted.md"),
  async run(input, options) {
    if (stringOption(options, "direction") === "md-html") {
      const { marked } = await import("marked");
      return marked.parse(input, { async: false });
    }
    const { default: TurndownService } = await import("turndown");
    return new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-" }).turndown(input) + "\n";
  },
});
