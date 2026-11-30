import { OPERATIONS, CATEGORIES } from "./registry";
import type { Operation } from "./types";

/**
 * Tool search for the command palette: "compress pdf", "mp4 to webm", "extract audio", "json".
 * Every word of the query must match somewhere (name, aliases, category, formats, description);
 * the score favours matches in the name and aliases, and the tools used recently.
 */

function normalize(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9.+#]+/g, " ").trim();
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

const INDEX: Indexed[] = OPERATIONS.map((operation) => ({
  operation,
  name: normalize(operation.name),
  aliases: normalize(operation.aliases.join(" | ")),
  category: normalize(`${operation.category} ${CATEGORIES.find((category) => category.id === operation.category)?.name ?? ""}`),
  inputs: operation.kind === "file" ? operation.inputs : [],
  outputs: operation.kind === "file" ? operation.outputs : [],
  description: normalize(operation.description),
}));

const STOP_WORDS = new Set(["a", "an", "the", "my", "file", "files", "de", "en", "le", "la", "un", "une"]);

/** Words that are format names count as matches on inputs/outputs: "heic", "mp4". */
function wordScore(entry: Indexed, word: string): number {
  if (entry.name.split(" ").some((part) => part.startsWith(word))) return 10;
  if (entry.aliases.split(" ").some((part) => part.startsWith(word))) return 8;
  if (entry.inputs.includes(word) || entry.outputs.includes(word)) return 6;
  if (entry.category.split(" ").some((part) => part.startsWith(word))) return 4;
  if (word.length >= 3 && entry.description.includes(word)) return 2;
  return 0;
}

export function searchOperations(query: string, recent: string[] = []): Operation[] {
  const text = normalize(query);
  if (!text) {
    const recentOperations = recent.map((id) => OPERATIONS.find((operation) => operation.id === id)).filter((operation) => operation !== undefined);
    return [...recentOperations, ...OPERATIONS.filter((operation) => !recent.includes(operation.id))];
  }

  // "mp4 to webm" / "pdf → txt": the first format must be an input, the second an output.
  const conversion = /^(\S+)\s+(?:to|2|vers|en|->|→)\s+(\S+)$/.exec(text);
  const words = text.split(" ").filter((word) => !STOP_WORDS.has(word) && !["to", "2", "vers", "en"].includes(word));

  const scored = INDEX.map((entry) => {
    let score = 0;
    for (const word of words) {
      const value = wordScore(entry, word);
      if (value === 0) return { entry, score: 0 };
      score += value;
    }
    if (conversion) {
      const [, from, to] = conversion;
      if (entry.inputs.includes(from!) && entry.outputs.includes(to!)) score += 20;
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
