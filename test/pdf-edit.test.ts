import { readFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { findTextOperators } from "../src/pdf/content-stream";
import { isSameFont, PdfTextEditor } from "../src/pdf/edit-text";
import { placedLines, readShowOperations } from "../src/pdf/page-text";

const LIBERATION = new Uint8Array(readFileSync("node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf"));

const openPdf = (bytes: Uint8Array) => getDocument({ data: bytes.slice() }).promise;
const openEditor = async (bytes: Uint8Array) => PdfTextEditor.open(bytes, await openPdf(bytes));

/** What a reader sees: every text with its place and its font. */
async function readTexts(bytes: Uint8Array) {
  const page = await (await openPdf(bytes)).getPage(1);
  const content = await page.getTextContent();
  return content.items.flatMap((item) => ("str" in item && item.str.trim() ? [{ text: item.str, x: Math.round(item.transform[4]), font: item.fontName }] : []));
}

/** Two texts on one line, in a font that is embedded with only the letters used. */
async function makeInvoice(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(LIBERATION, { subset: true, customName: "ABCDEF+LiberationSans" });
  const page = doc.addPage([400, 200]);
  page.drawText("Facture 2024", { x: 20, y: 100, size: 14, font });
  page.drawText("Total 40", { x: 250, y: 100, size: 14, font });
  return doc.save();
}

describe("text operators of a content stream", () => {
  it("finds them with their font, whatever surrounds them", () => {
    const stream = String.raw`q /F1 12 Tf (a\)\101(b)) Tj Q BI /W 1 ID (fake) Tj EI /F#32 9 Tf [<4142> -20 (C)] TJ % (no) Tj
1 2 (x) " (y) '`;
    expect(findTextOperators(stream).map(({ operator, codes, fontKey, spacing }) => [operator, codes, fontKey, spacing])).toEqual([
      ["Tj", "a)A(b)", "F1", ""], ["TJ", "ABC", "F2", ""], ['"', "x", "F2", "1 2"], ["'", "y", "F2", ""],
    ]);
    for (const { start, end } of findTextOperators(stream)) expect(stream.slice(start, end)).toMatch(/^[(\[1].*(Tj|TJ|"|')$/s);
  });
});

describe("PDF text editor", () => {
  it("rewrites a text with the embedded font, and leaves the rest where it was", async () => {
    const original = await makeInvoice();
    const editor = await openEditor(original);
    const [title] = await editor.segments(1);
    expect(title).toMatchObject({ text: "Facture 2024", fontName: "LiberationSans" });
    const edit = { page: 1, segment: title!.id, text: "Facture 4002 ou 420" };
    expect(await editor.missingCharacters(edit)).toEqual([]);

    const before = await readTexts(original);
    const after = await readTexts(await editor.apply([edit]));
    expect(after.map(({ text }) => text)).toEqual(["Facture 4002 ou 420", "Total 40"]);
    expect(after.map(({ x }) => x)).toEqual(before.map(({ x }) => x));
    expect(new Set(after.map(({ font }) => font)).size).toBe(1);
  });

  it("refuses a letter the font does not have, unless its complete file is given", async () => {
    const editor = await openEditor(await makeInvoice());
    const edit = { page: 1, segment: (await editor.segments(1))[0]!.id, text: "Reçu 2025" };
    expect(await editor.missingCharacters(edit)).toEqual(["R", "ç", "5"]);
    await expect(editor.apply([edit])).rejects.toThrow(/LiberationSans.*ç/);

    const texts = await readTexts(await editor.apply([edit], [LIBERATION]));
    expect(texts.map(({ text }) => text)).toEqual(["Reçu 2025", "Total 40"]);
    // Still the same font for whoever opens the edited file.
    const reopened = await openEditor(await editor.apply([edit], [LIBERATION]));
    expect(new Set((await reopened.segments(1)).map(({ fontName }) => fontName))).toEqual(new Set(["LiberationSans"]));
  });

  it("does not take a font with another name", async () => {
    const editor = await openEditor(await makeInvoice());
    const bold = new Uint8Array(readFileSync("node_modules/pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf"));
    await expect(editor.apply([{ page: 1, segment: 0, text: "Reçu" }], [bold])).rejects.toThrow(/ne contient pas/);
    expect(isSameFont("ABCDEF+Arial,Bold", "Arial-Bold")).toBe(true);
    expect(isSameFont("Arial", "Arial-Bold")).toBe(false);
  });

  it("writes any Latin letter with a standard font, and removes the old text from the file", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 200]).drawText("SecretName", { x: 20, y: 100, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) });
    const editor = await openEditor(await doc.save());
    const edited = await editor.apply([{ page: 1, segment: 0, text: "Élodie Œuvré, 12 €" }]);
    expect((await readTexts(edited)).map(({ text }) => text)).toEqual(["Élodie Œuvré, 12 €"]);

    const { decodePDFRawStream, PDFRawStream } = await import("pdf-lib");
    const streams = (await PDFDocument.load(edited)).context.enumerateIndirectObjects().flatMap(([, object]) =>
      object instanceof PDFRawStream ? [new TextDecoder("latin1").decode(decodePDFRawStream(object).decode())] : []);
    const hex = Array.from("SecretName", (char) => char.charCodeAt(0).toString(16)).join("");
    for (const stream of streams) expect(stream.toLowerCase()).not.toContain(hex);
  });

  it("empties a text", async () => {
    const editor = await openEditor(await makeInvoice());
    expect((await readTexts(await editor.apply([{ page: 1, segment: 0, text: "" }]))).map(({ text }) => text)).toEqual(["Total 40"]);
  });
});

describe("placed letters", () => {
  it("gives each letter its place, in reading order", async () => {
    const page = await (await openPdf(await makeInvoice())).getPage(1);
    const [line] = placedLines(await readShowOperations(page));
    expect(line!.map(({ char }) => char).join("")).toBe("Facture 2024 Total 40");
    expect(line![0]!.box.x).toBeCloseTo(20, 1);
    expect(line!.find(({ char }) => char === "T")!.box.x).toBeCloseTo(250, 1);
  });
});
