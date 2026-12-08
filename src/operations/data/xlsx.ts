import { OperationError } from "../types";

/**
 * Writes a minimal .xlsx workbook (Office Open XML): one sheet, inline strings, numbers kept as numbers.
 * An .xlsx is a ZIP of XML files; these five are the smallest set Excel, LibreOffice and Google Sheets accept.
 */

function escapeXml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!)
    // Control characters are not allowed in XML 1.0.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

/** 0 → "A", 25 → "Z", 26 → "AA". */
export function columnName(index: number): string {
  let name = "";
  for (let rest = index + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) name = String.fromCharCode(65 + ((rest - 1) % 26)) + name;
  return name;
}

const NUMBER = /^-?(0|[1-9]\d{0,14})(\.\d+)?$/;

export async function writeXlsx(rows: string[][], sheetName = "Sheet1"): Promise<Uint8Array> {
  const { strToU8, zipSync } = await import("fflate");
  const sheetRows = rows.map((row, rowIndex) => {
    const cells = row.map((value, column) => {
      const ref = `${columnName(column)}${rowIndex + 1}`;
      // Leading zeros (zip codes, phone numbers) stay text.
      return NUMBER.test(value)
        ? `<c r="${ref}"><v>${value}</v></c>`
        : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
    });
    return `<row r="${rowIndex + 1}">${cells.join("")}</row>`;
  });

  const files: Record<string, string> = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escapeXml(sheetName.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows.join("")}</sheetData></worksheet>`,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, xml]) => [path, strToU8(xml)])));
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const decodeXml = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi, (_, hex: string, decimal: string, name: string) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : decimal ? String.fromCodePoint(Number(decimal)) : ENTITIES[name.toLowerCase()]!);
const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
/** The text of every <t> inside (rich text is split in runs). */
const runsText = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1]!)).join("");
/** "A" → 0, "AA" → 26: the inverse of columnName. */
const columnIndex = (ref: string) => [...ref.replace(/\d+$/, "")].reduce((total, char) => total * 26 + char.charCodeAt(0) - 64, 0) - 1;

/**
 * Reads every sheet of an .xlsx as rows of text, as Excel shows the stored values.
 * Workbooks are machine-written XML, so plain regular expressions read them, in a worker too (no DOMParser there).
 * shortcut: dates come out as Excel serial numbers (their format lives in styles.xml); read the styles if asked.
 */
export async function readXlsx(data: Uint8Array): Promise<{ name: string; rows: string[][] }[]> {
  const { strFromU8, unzipSync } = await import("fflate");
  let files;
  try {
    files = unzipSync(data, { filter: (file) => file.name.startsWith("xl/") });
  } catch {
    throw new OperationError("Ce fichier n'est pas un classeur .xlsx lisible.");
  }
  const read = (path: string) => (files[path] ? strFromU8(files[path]) : "");
  const shared = [...read("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) => runsText(match[1]!));
  const targets = new Map(
    [...read("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)].map((match) => [attribute(match[0], "Id"), attribute(match[0], "Target")]),
  );
  const sheets = [...read("xl/workbook.xml").matchAll(/<sheet\b[^>]*>/g)].map((match) => {
    const target = targets.get(attribute(match[0], "r:id")) ?? "";
    return { name: decodeXml(attribute(match[0], "name")), path: target.startsWith("/") ? target.slice(1) : `xl/${target}` };
  });
  if (sheets.length === 0) throw new OperationError("Ce fichier n'est pas un classeur .xlsx lisible.");

  return sheets.map(({ name, path }) => {
    const rows: string[][] = [];
    for (const row of read(path).matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const cells: string[] = [];
      for (const cell of (row[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const type = attribute(cell[1]!, "t");
        const raw = /<v>([\s\S]*?)<\/v>/.exec(cell[2] ?? "")?.[1];
        const value =
          type === "s" ? (shared[Number(raw)] ?? "")
          : type === "inlineStr" ? runsText(cell[2] ?? "")
          : type === "b" ? (raw === "1" ? "TRUE" : "FALSE")
          : decodeXml(raw ?? "");
        const ref = attribute(cell[1]!, "r");
        cells[ref ? columnIndex(ref) : cells.length] = value;
      }
      const index = Number(attribute(row[1]!, "r")) - 1;
      rows[index >= 0 ? index : rows.length] = Array.from(cells, (value) => value ?? "");
    }
    return { name, rows: Array.from(rows, (row) => row ?? []) };
  });
}
