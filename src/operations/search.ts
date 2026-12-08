import { OPERATIONS, CATEGORIES } from "./registry";
import type { Operation } from "./types";

/**
 * Tool search for the command palette: "compress pdf", "mp4 to webm", "extract audio", "json".
 * Every word of the query must match somewhere (name, aliases, category, formats, description);
 * the score favours matches in the name and aliases, and the tools used recently.
 */

function normalize(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{M}\p{N}.+#]+/gu, " ").trim();
}

interface Indexed {
  operation: Operation;
  name: string;
  aliases: string;
  category: string;
  inputs: string[];
  outputs: string[];
  description: string;
}

// Built on the first search: the tools are translated at start (src/i18n.ts), after this module loads.
let INDEX: Indexed[] | undefined;
const buildIndex = (): Indexed[] => OPERATIONS.map((operation) => ({
  operation,
  name: normalize(operation.name),
  aliases: normalize(operation.aliases.join(" | ")),
  category: normalize(`${operation.category} ${CATEGORIES.find((category) => category.id === operation.category)?.name ?? ""}`),
  inputs: operation.kind === "file" ? operation.inputs : [],
  outputs: operation.kind === "file" ? operation.outputs : [],
  description: normalize(operation.description),
}));

const STOP_WORDS = new Set([
  "an", "the", "my", "file", "files", "fichier", "fichiers", "de", "des", "du", "le", "la", "les", "un", "une", "au", "aux",
  "mon", "mes", "ce", "cette", "ces", "et", "and", "of", "for", "pour", "with", "avec",
]);
/** Words between two formats that make a conversion: "pdf en png", "mp4 to webm" (arrows are gone after normalize). */
const CONVERSION_WORDS = ["to", "2", "vers", "en", "in", "into", "a", "zu", "nach", "الى", "إلى"];
const CONVERSION = new RegExp(`(?:^| )([a-z0-9.]+) (?:${CONVERSION_WORDS.map(normalize).join("|")}) ([a-z0-9.]+)(?: |$)`);

/** Words that are format names count as matches on inputs/outputs: "heic", "mp4". */
function wordScore(entry: Indexed, word: string): number {
  if (entry.name.split(" ").some((part) => part.startsWith(word))) return 10;
  if (entry.aliases.split(" ").some((part) => part.startsWith(word))) return 8;
  if (entry.inputs.includes(word) || entry.outputs.includes(word)) return 6;
  if (entry.category.split(" ").some((part) => part.startsWith(word))) return 4;
  if (word.length >= 3 && entry.description.includes(word)) return 2;
  return 0;
}

/** "convertir pdf en png" → { from: "pdf", to: "png" }, to preset the format of the tool opened. */
export function parseConversion(query: string): { from: string; to: string } | undefined {
  const match = CONVERSION.exec(normalize(query));
  return match ? { from: match[1]!, to: match[2]! } : undefined;
}

export function searchOperations(query: string, recent: string[] = []): Operation[] {
  const text = normalize(query);
  if (!text) {
    const recentOperations = recent.map((id) => OPERATIONS.find((operation) => operation.id === id)).filter((operation) => operation !== undefined);
    return [...recentOperations, ...OPERATIONS.filter((operation) => !recent.includes(operation.id))];
  }

  // "convertir mp4 en webm": the first format must be an input, the second an output.
  const conversion = CONVERSION.exec(text);
  const words = text.split(" ").filter((word) => word.length > 1 && !STOP_WORDS.has(word) && !CONVERSION_WORDS.includes(word));

  INDEX ??= buildIndex();
  const scored = INDEX.map((entry) => {
    // A tool that does the conversion asked is a result even when the other words ("convertir", "change") miss.
    const converts = conversion !== null && entry.inputs.includes(conversion[1]!) && entry.outputs.includes(conversion[2]!);
    let score = converts ? 20 : 0;
    for (const word of words) {
      const value = wordScore(entry, word);
      if (value === 0 && !converts) return { entry, score: 0 };
      score += value;
    }
    if (entry.aliases.split(" | ").some((alias) => alias === text) || entry.name === text) score += 30;
    if (recent.includes(entry.operation.id)) score += 1;
    return { entry, score };
  });

  return scored
    .filter((result) => result.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((result) => result.entry.operation);
}

const RECENT_KEY = "rohan-recent-tools";

export function recentTools(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function rememberTool(id: string): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentTools().filter((other) => other !== id)].slice(0, 8)));
  } catch {
    // Storage unavailable: no history.
  }
}
