import { baseName, detectFile } from "../../files/detect";
import { decodeText } from "../system/code-pages";
import { type FileOperation, OperationError } from "../types";
import { writeCsv } from "./csv";

/** Contacts (vCard) and calendars (iCalendar) share one syntax: NAME;PARAMETER=x:value, long lines being folded. */

interface Property {
  name: string;
  /** "TZID=Europe/Paris", "ENCODING=QUOTED-PRINTABLE", or a bare "CELL" in vCard 2.1. */
  parameters: string[];
  value: string;
}

/** vCard 2.1, from older phones, writes accents as "=C3=A9". */
function decodeQuotedPrintable(text: string, charset: string): string {
  const bytes = [...new TextEncoder().encode(text)];
  const decoded: number[] = [];
  for (let index = 0; index < bytes.length; index++) {
    const code = bytes[index] === 0x3d ? String.fromCharCode(...bytes.slice(index + 1, index + 3)) : "";
    if (/^[0-9a-f]{2}$/i.test(code)) {
      decoded.push(parseInt(code, 16));
      index += 2;
    } else {
      decoded.push(bytes[index]!);
    }
  }
  return decodeText(new Uint8Array(decoded), charset === "iso-8859-1" ? "windows-1252" : charset === "utf-8" ? charset : "auto");
}

function parseLine(line: string): Property | undefined {
  // The value starts at the first colon outside quotes: ATTENDEE;CN="Doe: John":mailto:…
  const match = /^((?:[^":]|"[^"]*")+):(.*)$/s.exec(line);
  if (!match) return undefined;
  const [fullName = "", ...parameters] = match[1]!.split(";");
  // "item1.TEL" (Apple) → "TEL".
  const name = fullName.split(".").pop()!.toUpperCase();
  const isQuotedPrintable = parameters.some((parameter) => /quoted-printable/i.test(parameter));
  const charset = parameters.find((parameter) => /^charset=/i.test(parameter))?.slice(8).toLowerCase() ?? "";
  return { name, parameters, value: isQuotedPrintable ? decodeQuotedPrintable(match[2]!, charset) : match[2]! };
}

/** The properties of each BEGIN:<kind> … END:<kind> block, without those of the blocks nested in it (alarms). */
export function readBlocks(text: string, kind: "VCARD" | "VEVENT"): Property[][] {
  const lines = text
    .replace(/\r\n?/g, "\n")
    // A long line goes on after a line break and a space; in quoted-printable, after "=" and a line break.
    .replace(/\n[ \t]/g, "")
    .replace(/^([^:\n]*quoted-printable[^:\n]*:)((?:.*=\n)+)/gim, (_match, start: string, folded: string) => start + folded.replaceAll("=\n", ""))
    .split("\n");
  const blocks: Property[][] = [];
  let current: Property[] | undefined;
  let nested = 0;
  for (const line of lines) {
    const property = parseLine(line);
    if (!property) continue;
    const value = property.value.trim().toUpperCase();
    if (property.name === "BEGIN" && value === kind && !current) current = [];
    else if (property.name === "BEGIN" && current) nested++;
    else if (property.name === "END" && nested > 0) nested--;
    else if (property.name === "END" && current) {
      blocks.push(current);
      current = undefined;
    } else if (nested === 0) current?.push(property);
  }
  return blocks;
}

const unescapeValue = (text: string) => text.replace(/\\([nN,;\\])/g, (_match, char: string) => (char.toLowerCase() === "n" ? "\n" : char)).trim();
/** "Rue;Ville;;" → "Rue, Ville": the parts are separated by semicolons that are not escaped. */
const joinParts = (text: string) => text.split(/(?<!\\);/).map(unescapeValue).filter(Boolean).join(", ");

/** "20240131T090000Z" → "2024-01-31 09:00:00Z"; "20240131" → "2024-01-31". */
const readableDate = (text: string) =>
  text.replace(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/, (_match, year, month, day, hour, minute, second, zone) =>
    `${year}-${month}-${day}${hour ? ` ${hour}:${minute}:${second}${zone}` : ""}`);

function contactRow(card: Property[]): string[] {
  const all = (name: string) => card.filter((property) => property.name === name).map((property) => property.value);
  const first = (name: string) => unescapeValue(all(name)[0] ?? "");
  // N is "Last;First;Middle;Prefix;Suffix".
  const [lastName = "", firstName = ""] = (all("N")[0] ?? "").split(/(?<!\\);/).map(unescapeValue);
  return [
    first("FN") || `${firstName} ${lastName}`.trim(), firstName, lastName, joinParts(all("ORG")[0] ?? ""), first("TITLE"),
    all("TEL").map((phone) => unescapeValue(phone).replace(/^tel:/i, "")).join(" | "), all("EMAIL").map(unescapeValue).join(" | "),
    all("ADR").map(joinParts).join(" | "), readableDate(first("BDAY")), all("URL").map(unescapeValue).join(" | "), first("NOTE"),
  ];
}

function eventRow(event: Property[]): string[] {
  const find = (name: string) => event.find((property) => property.name === name);
  const text = (name: string) => unescapeValue(find(name)?.value ?? "");
  const timeZone = find("DTSTART")?.parameters.find((parameter) => /^tzid=/i.test(parameter))?.slice(5) ?? "";
  return [
    text("SUMMARY"), readableDate(text("DTSTART")), readableDate(text("DTEND")), timeZone.replaceAll('"', ""), text("LOCATION"),
    text("DESCRIPTION"), text("ORGANIZER").replace(/^mailto:/i, ""), text("RRULE"),
  ];
}

const CONTACT_COLUMNS = ["name", "first_name", "last_name", "organization", "title", "phones", "emails", "addresses", "birthday", "websites", "note"];
const EVENT_COLUMNS = ["summary", "start", "end", "time_zone", "location", "description", "organizer", "recurrence"];

export const contactsCsv: FileOperation = {
  kind: "file",
  id: "contacts-csv",
  name: "Contacts et agenda en CSV",
  description: "Transformer des contacts vCard (.vcf, anciens téléphones compris) ou un agenda iCalendar (.ics) en tableau CSV.",
  category: "data",
  aliases: ["vcf to csv", "vcard to csv", "ics to csv", "contacts to excel", "calendar to csv", "carnet d'adresses", "outlook", "google contacts"],
  inputs: ["vcf", "ics"],
  outputs: ["csv"],
  runtime: "worker",
  batch: "each",
  fields: [],
  async run([file]) {
    const { format } = await detectFile(file!);
    const text = decodeText(new Uint8Array(await file!.arrayBuffer()));
    const rows = format === "vcf"
      ? [CONTACT_COLUMNS, ...readBlocks(text, "VCARD").map(contactRow)]
      : [EVENT_COLUMNS, ...readBlocks(text, "VEVENT").map(eventRow)];
    if (rows.length === 1) throw new OperationError("Ce fichier ne contient ni contact ni événement.");
    // With a byte order mark, without which Excel breaks the accents.
    return [{ name: `${baseName(file!.name)}.csv`, blob: new Blob(["\uFEFF" + writeCsv(rows)], { type: "text/csv" }) }];
  },
};
