import { booleanOption, OperationError, type Options, stringOption, type TextOperation } from "../types";
import { csvToObjects, parseCsv } from "./csv";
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
    { value: "2", label: "2 spaces" },
    { value: "4", label: "4 spaces" },
    { value: "tab", label: "Tab" },
    { value: "minify", label: "Minify" },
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
      throw new OperationError(`Invalid JSON at line ${before.length}, column ${before.at(-1)!.length + 1}: ${message.replace(/ in JSON at position \d+.*$/, "")}.`);
    }
    throw new OperationError(`Invalid JSON: ${message}`);
  }
}

export const jsonFormat = textOperation({
  id: "json-format",
  name: "JSON formatter",
  description: "Validate, indent, minify and sort JSON. Errors give the line and column.",
  aliases: ["json validator", "pretty print json", "beautify json", "minify json", "json lint"],
  inputLabel: "JSON",
  fields: [indentField, { kind: "boolean", key: "sort", label: "Sort keys", default: false }],
  outputName: () => "formatted.json",
  async run(input, options) {
    const value = parseJson(input);
    return JSON.stringify(booleanOption(options, "sort") ? sortKeys(value) : value, null, indentOf(options)) + "\n";
  },
});

export const yamlJson = textOperation({
  id: "yaml-json",
  name: "YAML ↔ JSON",
  description: "Convert YAML to JSON, or JSON to YAML. Also validates and re-formats YAML.",
  aliases: ["yaml to json", "json to yaml", "yaml formatter", "yml", "yaml validator"],
  inputLabel: "Input",
  fields: [
    {
      kind: "select",
      key: "direction",
      label: "Convert",
      default: "yaml-json",
      choices: [
        { value: "yaml-json", label: "YAML → JSON" },
        { value: "json-yaml", label: "JSON → YAML" },
        { value: "yaml-yaml", label: "YAML → formatted YAML" },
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
      throw new OperationError(`Invalid YAML: ${error instanceof Error ? error.message : String(error)}`);
    }
  },
});

export const tomlJson = textOperation({
  id: "toml-json",
  name: "TOML ↔ JSON",
  description: "Convert TOML to JSON, or JSON to TOML.",
  aliases: ["toml to json", "json to toml", "toml formatter", "toml validator"],
  inputLabel: "Input",
  fields: [
    {
      kind: "select",
      key: "direction",
      label: "Convert",
      default: "toml-json",
      choices: [
        { value: "toml-json", label: "TOML → JSON" },
        { value: "json-toml", label: "JSON → TOML" },
        { value: "toml-toml", label: "TOML → formatted TOML" },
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
      throw new OperationError(`Invalid TOML: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
    }
  },
});

export const xmlFormat = textOperation({
  id: "xml-format",
  name: "XML formatter",
  description: "Validate, indent or minify XML.",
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
  name: "CSV to JSON",
  description: "Turn CSV (comma, semicolon or tab) into a JSON array of objects or of rows.",
  aliases: ["csv to json", "csv parser", "tsv to json", "spreadsheet to json"],
  inputLabel: "CSV",
  fields: [
    {
      kind: "select",
      key: "delimiter",
      label: "Separator",
      default: "auto",
      choices: [
        { value: "auto", label: "Detect" },
        { value: ",", label: "Comma" },
        { value: ";", label: "Semicolon" },
        { value: "tab", label: "Tab" },
      ],
    },
    { kind: "boolean", key: "header", label: "First row is the header", default: true },
  ],
  outputName: () => "data.json",
  async run(input, options) {
    const delimiter = stringOption(options, "delimiter");
    const rows = parseCsv(input, delimiter === "auto" ? undefined : delimiter === "tab" ? "\t" : delimiter);
    return JSON.stringify(booleanOption(options, "header") ? csvToObjects(rows) : rows, null, 2) + "\n";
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
    throw new OperationError("This is not valid base64.");
  }
}

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new OperationError("The decoded bytes are not UTF-8 text (it may be a binary file).");
  }
}

export const base64 = textOperation({
  id: "base64",
  name: "Base64 encode / decode",
  description: "Encode text to base64 (standard or URL-safe), or decode it. UTF-8 safe.",
  aliases: ["base64 encoder", "base64 decoder", "b64", "atob", "btoa"],
  inputLabel: "Input",
  fields: [
    {
      kind: "select",
      key: "mode",
      label: "Mode",
      default: "encode",
      choices: [
        { value: "encode", label: "Encode" },
        { value: "decode", label: "Decode" },
      ],
    },
    { kind: "boolean", key: "urlSafe", label: "URL-safe alphabet (- and _, no padding)", default: false },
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
  name: "URL encode / decode",
  description: "Percent-encode text for a URL, or decode it.",
  aliases: ["url encoder", "url decoder", "percent encoding", "encodeURIComponent", "urlencode"],
  inputLabel: "Input",
  fields: [
    {
      kind: "select",
      key: "mode",
      label: "Mode",
      default: "encode-component",
      choices: [
        { value: "encode-component", label: "Encode a parameter (everything)" },
        { value: "encode-url", label: "Encode a full URL (keeps : / ? & =)" },
        { value: "decode", label: "Decode" },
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
      throw new OperationError("This text has an invalid % sequence.");
    }
  },
});

export const jwtDecode = textOperation({
  id: "jwt-decode",
  name: "JWT decoder",
  description: "Read the header and payload of a JSON Web Token, with its dates in clear. The signature is not verified.",
  aliases: ["jwt", "decode token", "json web token", "bearer token"],
  inputLabel: "Token",
  fields: [],
  outputName: () => "token.json",
  async run(input) {
    const parts = input.trim().replace(/^Bearer\s+/i, "").split(".");
    if (parts.length !== 3) throw new OperationError("A JWT has three parts separated by dots.");
    const decode = (part: string, label: string) => {
      try {
        return JSON.parse(decodeUtf8(base64ToBytes(part))) as Record<string, unknown>;
      } catch {
        throw new OperationError(`The ${label} is not valid base64url JSON.`);
      }
    };
    const header = decode(parts[0]!, "header");
    const payload = decode(parts[1]!, "payload");
    const dates: Record<string, string> = {};
    for (const claim of ["iat", "nbf", "exp"]) {
      const value = payload[claim];
      if (typeof value === "number") dates[claim] = new Date(value * 1000).toISOString();
    }
    if (typeof payload.exp === "number") dates.status = payload.exp * 1000 < Date.now() ? "expired" : "not expired";
    return JSON.stringify({ header, payload, dates, signature: "not verified" }, null, 2) + "\n";
  },
});

export const hashText = textOperation({
  id: "hash-text",
  name: "Hash generator",
  description: "MD5, SHA-1, SHA-256, SHA-384, SHA-512 and SHA3-256 of a text. For files, see Checksum.",
  aliases: ["md5", "sha256", "sha1", "sha512", "hash", "digest", "sha3"],
  inputLabel: "Text",
  fields: [
    {
      kind: "select",
      key: "algorithm",
      label: "Algorithm",
      default: "all",
      choices: [
        { value: "all", label: "All" },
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
      if (!run) throw new OperationError(`Unknown algorithm "${name}".`);
      return algorithm === "all" ? `${name.toUpperCase().padEnd(7)} ${await run(input)}` : await run(input);
    }));
    return lines.join("\n") + "\n";
  },
});

export const sqlFormat = textOperation({
  id: "sql-format",
  name: "SQL formatter",
  description: "Indent SQL queries, for PostgreSQL, MySQL, SQLite, SQL Server and standard SQL.",
  aliases: ["sql beautifier", "pretty sql", "format query", "postgres", "mysql"],
  inputLabel: "SQL",
  fields: [
    {
      kind: "select",
      key: "language",
      label: "Dialect",
      default: "sql",
      choices: [
        { value: "sql", label: "Standard SQL" },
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
      label: "Keywords",
      default: "upper",
      choices: [
        { value: "upper", label: "UPPER" },
        { value: "lower", label: "lower" },
        { value: "preserve", label: "As typed" },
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
      throw new OperationError(`Cannot format: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
    }
  },
});

export const diffCheck = textOperation({
  id: "diff",
  name: "Diff checker",
  description: "Compare two texts line by line: what was added, removed or kept.",
  aliases: ["compare text", "text diff", "difference", "compare files"],
  inputLabel: "Original",
  secondInputLabel: "Changed",
  outputSyntax: "diff",
  fields: [{ kind: "boolean", key: "ignoreWhitespace", label: "Ignore spaces", default: false }],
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
  description: "Render Markdown to HTML, or turn HTML back into Markdown.",
  aliases: ["markdown to html", "html to markdown", "md to html", "html to md", "render markdown"],
  inputLabel: "Input",
  fields: [
    {
      kind: "select",
      key: "direction",
      label: "Convert",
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
