import { baseName, extensionOf } from "../../files/detect";
import { writeCsv } from "../data/csv";
import { parseJson } from "../data/text-operations";
import { booleanOption, type FileOperation, numberOption, OperationError, stringOption, type TextOperation } from "../types";
import { describeCertificates } from "./certificate";
import { CODE_PAGES, decodeText } from "./code-pages";
import { describeNetwork, splitNetwork } from "./ip";
import { PACKET_COLUMNS, packetRows } from "./pcap";

/** Network and system administration tools. Nothing is sent: a page cannot ping or resolve names anyway. */

function textOperation(spec: Omit<TextOperation, "kind" | "category">): TextOperation {
  return { kind: "text", category: "system", ...spec };
}

const toJson = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

export const subnetCalculator = textOperation({
  id: "subnet",
  name: "Calculateur de sous-réseau IP",
  description: "Réseau, masque, plage d'adresses, nombre d'hôtes et formes décimale, hexadécimale et binaire d'une adresse IPv4 ou IPv6 (CIDR). Divise aussi un réseau.",
  aliases: ["cidr", "subnet calculator", "netmask", "masque réseau", "ip calculator", "ipv4", "ipv6", "ip en décimal", "vlsm"],
  inputLabel: "Adresse ou réseau (192.168.1.10/24)",
  fields: [{ kind: "text", key: "split", label: "Diviser en sous-réseaux (facultatif)", default: "", placeholder: "/26" }],
  outputName: () => "subnet.json",
  async run(input, options) {
    const split = stringOption(options, "split").trim().replace(/^\//, "");
    const networks = input.split(/\s+/).filter(Boolean).map((line) => ({
      ...describeNetwork(line),
      ...(split ? { subnets: splitNetwork(line, Number(split)) } : {}),
    }));
    return toJson(networks.length === 1 ? networks[0] : networks);
  },
});

export const urlParse = textOperation({
  id: "url-parse",
  name: "Analyser une URL",
  description: "Découper une URL : protocole, hôte, port, chemin, paramètres décodés et ancre.",
  aliases: ["url parser", "query string", "paramètres url", "parse url", "utm"],
  inputLabel: "URL",
  fields: [],
  outputName: () => "url.json",
  async run(input) {
    if (!URL.canParse(input.trim())) throw new OperationError("Ce n'est pas une URL complète, comme https://exemple.fr/page?id=1.");
    const url = new URL(input.trim());
    return toJson({
      protocol: url.protocol.replace(":", ""),
      username: url.username || undefined,
      host: url.hostname,
      port: url.port || undefined,
      path: url.pathname,
      // A list: the same parameter can come several times.
      parameters: [...url.searchParams].map(([name, value]) => ({ name, value })),
      fragment: url.hash.slice(1) || undefined,
    });
  },
});

export const certificateDecode = textOperation({
  id: "certificate-decode",
  name: "Lire un certificat TLS",
  description: "Titulaire, émetteur, dates, noms de domaine, algorithmes et empreinte d'un certificat X.509 (PEM, .crt, .cer), chaîne comprise.",
  aliases: ["ssl certificate", "x509", "pem", "crt", "decode certificate", "certificat ssl", "openssl x509", "https"],
  inputLabel: "Certificat (PEM)",
  fields: [],
  outputName: () => "certificate.json",
  async run(input) {
    return toJson(await describeCertificates(input));
  },
});

interface HarEntry {
  startedDateTime?: string;
  time?: number;
  request?: { method?: string; url?: string };
  response?: { status?: number; content?: { mimeType?: string; size?: number } };
}

export const harCsv = textOperation({
  id: "har-csv",
  name: "HAR en CSV",
  description: "Transformer un export réseau du navigateur (HAR) en tableau : date, méthode, statut, URL, type, taille et durée de chaque requête.",
  aliases: ["har viewer", "har to csv", "devtools network", "requêtes http", "http archive"],
  inputLabel: "HAR (JSON)",
  fields: [],
  outputName: () => "requests.csv",
  async run(input) {
    const entries = (parseJson(input) as { log?: { entries?: HarEntry[] } } | null)?.log?.entries;
    if (!Array.isArray(entries)) throw new OperationError("Ce n'est pas un fichier HAR : il manque la liste log.entries.");
    const rows = entries.map(({ startedDateTime, time, request, response }) => [
      startedDateTime, request?.method, response?.status, request?.url, response?.content?.mimeType, response?.content?.size, time === undefined ? "" : Math.round(time),
    ].map((value) => String(value ?? "")));
    return writeCsv([["started", "method", "status", "url", "type", "size_bytes", "duration_ms"], ...rows]);
  },
});

export const pcapCsv: FileOperation = {
  kind: "file",
  id: "pcap-csv",
  name: "Capture réseau en CSV",
  description: "Lister les paquets d'une capture Wireshark ou tcpdump (PCAP, PCAPNG) : heure, adresses, protocole, ports, drapeaux TCP et taille.",
  category: "system",
  aliases: ["pcap to csv", "wireshark", "tcpdump", "pcapng", "packet capture", "paquets", "trames"],
  inputs: ["pcap", "pcapng"],
  outputs: ["csv"],
  runtime: "worker",
  batch: "each",
  fields: [],
  // shortcut: the capture is read whole in memory; read it in chunks if captures over 1 GB matter.
  async run([file]) {
    const rows = packetRows(new Uint8Array(await file!.arrayBuffer()));
    if (rows.length === 0) throw new OperationError("Cette capture réseau est vide.");
    return [{ name: `${baseName(file!.name)}.csv`, blob: new Blob([writeCsv([PACKET_COLUMNS, ...rows])], { type: "text/csv" }) }];
  },
};

/** Clocks that count from another date than 1970, in units of 100 ns. */
const FILETIME_EPOCH = 116_444_736_000_000_000n; // 1601-01-01, Windows
const TICKS_EPOCH = 621_355_968_000_000_000n; // 0001-01-01, .NET

/** Nanoseconds since 1970, from a number whose size tells the unit, or from a date. */
function parseInstant(text: string, unit: string): bigint {
  if (!/^-?\d+$/.test(text)) {
    const milliseconds = Date.parse(text);
    if (Number.isNaN(milliseconds)) throw new OperationError(`« ${text} » n'est ni un nombre ni une date comme 2024-05-01T12:00:00Z.`);
    return BigInt(milliseconds) * 1_000_000n;
  }
  const value = BigInt(text);
  const digits = text.replace("-", "").length;
  const guessed = digits <= 11 ? "s" : digits <= 14 ? "ms" : digits <= 17 ? "us" : digits >= 19 ? "ns" : value < 300_000_000_000_000_000n ? "filetime" : "ticks";
  switch (unit === "auto" ? guessed : unit) {
    case "s": return value * 1_000_000_000n;
    case "ms": return value * 1_000_000n;
    case "us": return value * 1_000n;
    case "filetime": return (value - FILETIME_EPOCH) * 100n;
    case "ticks": return (value - TICKS_EPOCH) * 100n;
    default: return value;
  }
}

export const timestampConvert = textOperation({
  id: "timestamp",
  name: "Convertir un horodatage",
  description: "Timestamp Unix (s, ms, µs, ns), FILETIME Windows, ticks .NET ou date ISO : chacun vers tous les autres.",
  aliases: ["unix timestamp", "epoch", "epoch converter", "filetime", "ticks", "datetime", "date en timestamp", "timestamp to date"],
  inputLabel: "Horodatage ou date",
  fields: [
    {
      kind: "select",
      key: "unit",
      label: "Unité",
      default: "auto",
      choices: [
        { value: "auto", label: "Détecter" },
        { value: "s", label: "Unix, secondes" },
        { value: "ms", label: "Unix, millisecondes" },
        { value: "us", label: "Unix, microsecondes" },
        { value: "ns", label: "Unix, nanosecondes" },
        { value: "filetime", label: "FILETIME Windows / Active Directory" },
        { value: "ticks", label: "Ticks .NET" },
      ],
    },
  ],
  outputName: () => "timestamp.json",
  async run(input, options) {
    const nanoseconds = parseInstant(input.trim(), stringOption(options, "unit"));
    const milliseconds = nanoseconds / 1_000_000n;
    const date = new Date(Number(milliseconds));
    if (Number.isNaN(date.getTime())) throw new OperationError("Cette date est hors limites : vérifiez l'unité.");
    return toJson({
      utc: date.toISOString(),
      local: date.toString(),
      unixSeconds: (milliseconds / 1000n).toString(),
      unixMilliseconds: milliseconds.toString(),
      unixNanoseconds: nanoseconds.toString(),
      windowsFiletime: (nanoseconds / 100n + FILETIME_EPOCH).toString(),
      dotnetTicks: (nanoseconds / 100n + TICKS_EPOCH).toString(),
    });
  },
});

export const numberBase = textOperation({
  id: "number-base",
  name: "Convertir une base numérique",
  description: "Décimal, hexadécimal (0x), binaire (0b) et octal (0o), pour des nombres de toute taille.",
  aliases: ["hex to decimal", "binary to decimal", "decimal to hex", "hexadécimal", "binaire", "octal", "base converter"],
  inputLabel: "Nombre",
  fields: [
    {
      kind: "select",
      key: "base",
      label: "Base du nombre",
      default: "auto",
      choices: [
        { value: "auto", label: "Selon le préfixe (0x, 0b, 0o), sinon décimal" },
        { value: "0x", label: "Hexadécimal" },
        { value: "0b", label: "Binaire" },
        { value: "0o", label: "Octal" },
      ],
    },
  ],
  outputName: () => "number.json",
  async run(input, options) {
    const base = stringOption(options, "base");
    const digits = input.trim().replace(/[\s_]/g, "").toLowerCase();
    const text = base === "auto" || digits.startsWith(base) ? digits : base + digits;
    if (!/^(0x[0-9a-f]+|0b[01]+|0o[0-7]+|\d+)$/.test(text)) throw new OperationError("Ce nombre ne correspond pas à la base choisie.");
    const value = BigInt(text);
    return toJson({
      decimal: value.toString(),
      hexadecimal: `0x${value.toString(16).toUpperCase()}`,
      octal: `0o${value.toString(8)}`,
      binary: `0b${value.toString(2)}`,
      bits: value === 0n ? 0 : value.toString(2).length,
    });
  },
});

/** "755" → "rwxr-xr-x"; the optional first digit holds setuid (4), setgid (2) and sticky (1). */
function modeToSymbols(mode: number): string {
  const letters = [..."rwxrwxrwx"].map((letter, index) => (mode & (0o400 >> index) ? letter : "-"));
  const special = (bit: number, index: number, letter: string) => {
    if (mode & bit) letters[index] = letters[index] === "x" ? letter : letter.toUpperCase();
  };
  special(0o4000, 2, "s");
  special(0o2000, 5, "s");
  special(0o1000, 8, "t");
  return letters.join("");
}

function symbolsToMode(symbols: string): number {
  let mode = 0;
  [...symbols].forEach((letter, index) => {
    const isSpecialOnly = letter === "S" || letter === "T"; // the special bit without the execute one
    if (letter !== "-" && !isSpecialOnly) mode |= 0o400 >> index;
    if (/[st]/i.test(letter)) mode |= [0o4000, 0o2000, 0o1000][Math.floor(index / 3)]!;
  });
  return mode;
}

export const chmodCalculator = textOperation({
  id: "chmod",
  name: "Calculateur chmod",
  description: "Droits Unix : 755 en rwxr-xr-x, et l'inverse. Comprend setuid, setgid et sticky.",
  aliases: ["permissions", "droits linux", "chmod calculator", "rwx", "755", "644", "unix permissions"],
  inputLabel: "Droits (755 ou rwxr-xr-x)",
  fields: [],
  outputName: () => "chmod.json",
  async run(input) {
    const text = input.trim();
    // `ls -l` puts the type of the entry first: "-rwxr-xr-x", "drwxr-xr-x".
    const symbols = /^[-dlbcps]?((?:[r-][w-][xsS-]){2}[r-][w-][xtT-])$/.exec(text)?.[1];
    if (!symbols && !/^[0-7]{3,4}$/.test(text)) throw new OperationError("Écrivez des droits comme 755, 4755 ou rwxr-xr-x.");
    const mode = symbols ? symbolsToMode(symbols) : parseInt(text, 8);
    const symbolic = modeToSymbols(mode);
    const octal = mode.toString(8).padStart(3, "0");
    return toJson({ octal, symbolic, owner: symbolic.slice(0, 3), group: symbolic.slice(3, 6), others: symbolic.slice(6), command: `chmod ${octal} file` });
  },
});

const unquote = (text: string) => /^(["'])(.*)\1$/.exec(text)?.[2] ?? text;

/** INI, .env, .properties: "key = value" lines, in [sections] or not. Comments start with # or ; */
export function parseIni(text: string): Record<string, unknown> {
  // No prototype: a key named "__proto__" is then a key like any other.
  const newSection = () => Object.create(null) as Record<string, unknown>;
  const root = newSection();
  let section = root;
  for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const title = /^\[(.+)\]$/.exec(line)?.[1];
    if (title) {
      const existing = root[title];
      section = existing && typeof existing === "object" ? (existing as Record<string, unknown>) : newSection();
      root[title] = section;
      continue;
    }
    const pair = /^(?:export\s+)?([^=]+?)\s*=\s*(.*)$/.exec(line) ?? /^([^:]+?)\s*:\s*(.*)$/.exec(line);
    if (!pair) throw new OperationError(`Ligne ${index + 1} : attendu « clé = valeur » ou « [section] ».`);
    section[unquote(pair[1]!)] = unquote(pair[2]!);
  }
  return root;
}

function writeIni(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new OperationError("Le JSON doit être un objet : { \"clé\": \"valeur\" }.");
  const isSection = (item: unknown) => item !== null && typeof item === "object" && !Array.isArray(item);
  const pairs = (object: object) =>
    Object.entries(object).filter(([, item]) => !isSection(item)).map(([key, item]) => `${key}=${typeof item === "string" ? item : JSON.stringify(item)}`);
  const sections = Object.entries(value).filter(([, item]) => isSection(item)).map(([name, item]) => {
    if (Object.values(item as object).some(isSection)) throw new OperationError(`La section « ${name} » est trop imbriquée : un fichier INI n'a qu'un niveau.`);
    return [`[${name}]`, ...pairs(item as object)].join("\n");
  });
  return [pairs(value).join("\n"), ...sections].filter(Boolean).join("\n\n") + "\n";
}

export const iniJson = textOperation({
  id: "ini-json",
  name: "INI / .env ↔ JSON",
  description: "Convertir des fichiers de configuration INI, .env ou .properties en JSON, ou du JSON en INI.",
  aliases: ["ini to json", "env to json", "json to env", "properties", "dotenv", "config file", "php.ini"],
  inputLabel: "Entrée",
  fields: [
    {
      kind: "select",
      key: "direction",
      label: "Conversion",
      default: "ini-json",
      choices: [
        { value: "ini-json", label: "INI / .env → JSON" },
        { value: "json-ini", label: "JSON → INI / .env" },
      ],
    },
  ],
  outputName: (options) => (stringOption(options, "direction") === "ini-json" ? "converted.json" : "converted.ini"),
  async run(input, options) {
    return stringOption(options, "direction") === "ini-json" ? toJson(parseIni(input)) : writeIni(parseJson(input));
  },
});

export const textEncoding: FileOperation = {
  kind: "file",
  id: "text-encoding",
  name: "Réparer l'encodage d'un texte",
  description: "Convertir en UTF-8 un texte ancien (Windows, DOS, Mac, UTF-16…) aux accents cassés, et changer les fins de ligne (Windows, Unix).",
  category: "system",
  aliases: ["charset", "encoding", "convert to utf-8", "utf-8", "windows-1252", "ansi", "dos", "cp850", "accents", "crlf", "lf", "dos2unix", "bom", "iconv"],
  inputs: ["*"],
  outputs: ["*"],
  runtime: "worker",
  batch: "each",
  fields: [
    { kind: "select", key: "encoding", label: "Encodage d'origine", default: "auto", choices: [{ value: "auto", label: "Détecter (UTF-8, UTF-16, sinon Windows)" }, ...CODE_PAGES] },
    {
      kind: "select",
      key: "lineEnding",
      label: "Fins de ligne",
      default: "keep",
      choices: [
        { value: "keep", label: "Garder" },
        { value: "lf", label: "Unix, Mac (LF)" },
        { value: "crlf", label: "Windows (CRLF)" },
      ],
    },
    { kind: "boolean", key: "bom", label: "Ajouter une marque UTF-8 (BOM)", default: false, help: "Excel en a besoin pour afficher les accents d'un CSV." },
  ],
  async run([file], options) {
    let text = decodeText(new Uint8Array(await file!.arrayBuffer()), stringOption(options, "encoding"));
    const lineEnding = stringOption(options, "lineEnding");
    // Old Macs ended lines with a lone CR.
    if (lineEnding !== "keep") text = text.replace(/\r\n|\r|\n/g, lineEnding === "crlf" ? "\r\n" : "\n");
    const mark = booleanOption(options, "bom") ? "\uFEFF" : "";
    return [{ name: `${baseName(file!.name)}-utf8.${extensionOf(file!.name) || "txt"}`, blob: new Blob([mark + text], { type: "text/plain;charset=utf-8" }) }];
  },
};

export const hexDump: FileOperation = {
  kind: "file",
  id: "hex-dump",
  name: "Voir un fichier en hexadécimal",
  description: "Les octets d'un fichier en hexadécimal et en ASCII, à partir de la position de votre choix, comme xxd ou hexdump.",
  category: "system",
  aliases: ["hex viewer", "hexdump", "xxd", "hex editor", "octets", "binary viewer"],
  inputs: ["*"],
  outputs: ["txt"],
  runtime: "worker",
  batch: "each",
  fields: [
    { kind: "number", key: "offset", label: "Position de départ", default: 0, min: 0 },
    { kind: "number", key: "length", label: "Nombre d'octets", default: 4096, min: 1, max: 1_048_576 },
  ],
  async run([file], options) {
    const start = Math.max(0, Math.floor(numberOption(options, "offset")));
    const length = Math.min(1_048_576, Math.max(1, Math.floor(numberOption(options, "length"))));
    if (start >= file!.size) throw new OperationError("La position de départ est après la fin du fichier.");
    const bytes = new Uint8Array(await file!.slice(start, start + length).arrayBuffer());
    const lines: string[] = [];
    for (let index = 0; index < bytes.length; index += 16) {
      const row = [...bytes.subarray(index, index + 16)];
      const hex = row.map((byte) => byte.toString(16).padStart(2, "0")).join(" ");
      const ascii = row.map((byte) => (byte >= 32 && byte < 127 ? String.fromCharCode(byte) : ".")).join("");
      lines.push(`${(start + index).toString(16).padStart(8, "0")}  ${hex.padEnd(47)}  ${ascii}`);
    }
    return [{ name: `${file!.name}.hex.txt`, blob: new Blob([lines.join("\n") + "\n"], { type: "text/plain" }) }];
  },
};
