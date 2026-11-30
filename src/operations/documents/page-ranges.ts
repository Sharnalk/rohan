import { OperationError } from "../types";

/**
 * Parses "1-3, 5, 8-" into groups of 0-based page indices: [[0,1,2],[4],[7,8,9]] for a 10-page PDF.
 * "8-" runs to the last page, "-3" starts at the first. "all" (or an empty text) is every page.
 */
export function parsePageRanges(text: string, pageCount: number): number[][] {
  const trimmed = text.trim().toLowerCase();
  if (trimmed === "" || trimmed === "all") return [Array.from({ length: pageCount }, (_, index) => index)];

  return trimmed.split(/[,;\s]+/).filter(Boolean).map((part) => {
    const match = /^(\d*)(?:(-)(\d*))?$/.exec(part);
    if (!match || (!match[1] && !match[3])) throw new OperationError(`« ${part} » n'est pas une page ni une plage comme 2-5.`);
    const first = match[1] ? Number(match[1]) : 1;
    const last = match[2] ? (match[3] ? Number(match[3]) : pageCount) : first;
    if (first < 1 || last > pageCount || first > last) {
      throw new OperationError(`« ${part} » : le PDF a ${pageCount} page${pageCount === 1 ? "" : "s"}.`);
    }
    return Array.from({ length: last - first + 1 }, (_, index) => first - 1 + index);
  });
}

/** Parses "1:90, 3:180" into a map of 0-based page index → extra rotation in degrees. */
export function parseRotations(text: string, pageCount: number): Map<number, number> {
  const rotations = new Map<number, number>();
  for (const part of text.split(/[,;\s]+/).filter(Boolean)) {
    const match = /^(\d+):(-?\d+)$/.exec(part);
    const page = Number(match?.[1]);
    const angle = Number(match?.[2]);
    if (!match || page < 1 || page > pageCount || angle % 90 !== 0) {
      throw new OperationError(`« ${part} » n'est pas une rotation comme 2:90 (page:degrés, un multiple de 90).`);
    }
    rotations.set(page - 1, angle);
  }
  return rotations;
}
