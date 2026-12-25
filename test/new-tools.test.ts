import { PDFDocument } from "pdf-lib";
import decodeQR from "qr/decode.js";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { encodeQR } from "qr";
import { describe, expect, it } from "vitest";
import { detectBytes } from "../src/files/detect";
import { chainable } from "../src/jobs/workflow";
import { fileDecrypt, fileEncrypt } from "../src/operations/archives/encrypt";
import { createIdentity, signPdf } from "../src/operations/documents/pades";
import { pdfForm } from "../src/operations/documents/pdf-form";
import { isConvex } from "../src/operations/documents/photo-scan";
import { verifySignatures } from "../src/operations/documents/verify-signature";
import { cleanMask } from "../src/operations/images/clean-mask";
import { readingScale } from "../src/operations/images/image-text";
import { qrContent } from "../src/operations/images/qr";
import { clean, flatten } from "../src/operations/images/scan";
import { adjustPixels, cropBox } from "../src/operations/images/retouch";
import { getOperation } from "../src/operations/registry";
import { defaultOptions, type FileOperation, type Options } from "../src/operations/types";
import { toPixels } from "../src/operations/zones";
import { findBoxes } from "../src/pdf/find-text";
import { type PlacedChar, UNDECODED } from "../src/pdf/page-text";

const context = { signal: new AbortController().signal, progress: () => {} };
const run = async (operation: FileOperation, file: File, options: Options) => (await operation.run([file], { ...defaultOptions(operation), ...options }, context))[0]!;

describe("signature check", () => {
  const makePdf = async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 300]).drawText("Hello", { x: 50, y: 150 });
    return signPdf(await doc.save(), await createIdentity("Zoé Dupré"), { reason: "Accord" });
  };

  it("recognises an intact signature, and an identity nobody vouches for", async () => {
    const [report, ...others] = await verifySignatures(await makePdf());
    expect(others).toEqual([]);
    expect(report).toMatchObject({ intact: true, hasLaterChanges: false, selfSigned: true, signer: "CN=Zoé Dupré", reason: "Accord", claimsQualified: false });
    expect(Math.abs(report!.claimedDate!.getTime() - Date.now())).toBeLessThan(60_000);
  });

  it("sees a changed byte, and bytes added at the end", async () => {
    const signed = await makePdf();
    const changed = signed.slice();
    const position = new TextDecoder("latin1").decode(signed).indexOf("300 300") + 2;
    changed[position] = "1".charCodeAt(0);
    expect((await verifySignatures(changed))[0]).toMatchObject({ intact: false, signer: "CN=Zoé Dupré" });

    const longer = new Uint8Array([...signed, ...new TextEncoder().encode("\n% added")]);
    expect((await verifySignatures(longer))[0]).toMatchObject({ intact: true, hasLaterChanges: true });
  });

  it("does not trust a range that leaves out more than the signature", async () => {
    const signed = await makePdf();
    const text = new TextDecoder("latin1").decode(signed);
    const [range, , length] = /\/ByteRange \[(0) (\d+) \d+ \d+/.exec(text)!;
    const shorter = range.replace(length!, String(Number(length) - 1).padStart(length!.length, "0"));
    const forged = signed.slice();
    forged.set(new TextEncoder().encode(shorter), text.indexOf(range));
    expect((await verifySignatures(forged))[0]).toMatchObject({ intact: false });
  });

  it("finds nothing in an unsigned PDF", async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    expect(await verifySignatures(await doc.save())).toEqual([]);
  });
});

describe("search for redaction", () => {
  const line = (...chars: string[]): PlacedChar[] => chars.map((char, x) => ({ char, box: { x, y: 0, width: 1, height: 1 } }));
  const spans = (chars: string[], texts: string[], patterns: Parameters<typeof findBoxes>[2] = []) =>
    findBoxes([line(...chars)], texts, patterns).map(({ x, width }) => [x, x + width]);

  it("ignores case and accents, and reads through ligatures and undecoded letters", () => {
    expect(spans([..."M. ÉLODIE Dupré"], ["élodie  dupre"])).toEqual([[3, 15]]);
    expect(spans(["o", "ffi", "c", "e"], ["fice"])).toEqual([[1, 4]]);
    // Calibri draws "ti" as one glyph that some PDFs do not explain.
    expect(spans([..."Mar", UNDECODED, "n"], ["Martin"])).toEqual([[0, 5]]);
    expect(spans([..."Marc"], ["Martin"])).toEqual([]);
  });

  it("finds personal data by its shape", () => {
    const find = (text: string, pattern: Parameters<typeof findBoxes>[2][number]) => spans([...text], [], [pattern]).map(([from, to]) => text.slice(from, to));
    expect(find("Écrire à anne.martin@exemple.fr svp", "email")).toEqual(["anne.martin@exemple.fr"]);
    expect(find("Tél. 06 12 34 56 78 ou +33 6 12 34 56 78.", "phone")).toEqual(["06 12 34 56 78", "+33 6 12 34 56 78"]);
    expect(find("IBAN : FR76 3000 6000 0112 3456 7890 189 BIC", "iban")[0]).toContain("FR76 3000 6000 0112 3456 7890 189");
    expect(find("n° 2 85 05 78 006 084 36", "nir")).toEqual(["2 85 05 78 006 084 36"]);
    expect(find("Facture 2024-017 du 12/03/2024, 1 250,00 €", "phone")).toEqual([]);
  });

  it("covers the whole zone, even across pixels", () => {
    expect(toPixels({ x: 0.105, y: 0, width: 0.1, height: 1 }, 100, 50)).toEqual({ x: 9, y: 0, width: 13, height: 50 });
  });
});

describe("image to text", () => {
  it("enlarges screenshots, and keeps the width of a long one", () => {
    expect(readingScale(700, 160)).toBe(3);
    expect(readingScale(1000, 9000)).toBe(1);
    expect(readingScale(6000, 6000)).toBe(0.5);
  });
});

describe("image retouching", () => {
  it("keeps the crop inside the picture, whatever is drawn", () => {
    expect(cropBox({ x: 0.25, y: 0.5, width: 0.5, height: 0.25 }, 200, 100)).toEqual({ x: 50, y: 50, width: 100, height: 25 });
    expect(cropBox({ x: 1, y: 1, width: 0.1, height: 0.1 }, 200, 100)).toEqual({ x: 199, y: 99, width: 1, height: 1 });
  });

  it("changes nothing at 100 %, and leaves transparency alone", () => {
    const adjusted = (settings: Partial<Parameters<typeof adjustPixels>[1]>) => {
      const data = Uint8ClampedArray.from([200, 100, 50, 7]);
      adjustPixels(data, { brightness: 1, contrast: 1, saturation: 1, ...settings });
      return [...data];
    };
    expect(adjusted({})).toEqual([200, 100, 50, 7]);
    expect(adjusted({ brightness: 2 })).toEqual([255, 200, 100, 7]);
    expect(adjusted({ brightness: 0 })).toEqual([0, 0, 0, 7]);
    expect(adjusted({ saturation: 0 })).toEqual([118, 118, 118, 7]);
  });

  it("removes a lone dot from a mask, and keeps a solid shape", () => {
    const mask = new Float32Array(100);
    mask[11] = 1;
    for (let y = 4; y < 10; y++) for (let x = 4; x < 10; x++) mask[y * 10 + x] = 1;
    const clean = cleanMask(mask, 10);
    expect(clean[11]).toBe(0);
    expect(clean[6 * 10 + 6]).toBe(1);
    expect(clean[4 * 10 + 6]).toBe(1);
  });
});

describe("PDF forms", () => {
  const makeForm = async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 300]);
    const form = doc.getForm();
    form.createTextField("nom").addToPage(page, { x: 10, y: 250, width: 100, height: 20 });
    form.createCheckBox("accord").addToPage(page, { x: 10, y: 200, width: 15, height: 15 });
    const radio = form.createRadioGroup("civilite");
    radio.addOptionToPage("Mme", page, { x: 10, y: 150, width: 15, height: 15 });
    radio.addOptionToPage("M", page, { x: 40, y: 150, width: 15, height: 15 });
    const list = form.createDropdown("pays");
    list.setOptions(["France", "Belgique"]);
    list.addToPage(page, { x: 10, y: 100, width: 100, height: 20 });
    return new File([(await doc.save()) as Uint8Array<ArrayBuffer>], "form.pdf");
  };

  it("fills every kind of field, then flattens them", async () => {
    const file = await makeForm();
    // The same identifiers as the editor, from pdf.js.
    const pdf = await getDocument({ data: new Uint8Array(await file.arrayBuffer()), verbosity: 0 }).promise;
    const widgets = await (await pdf.getPage(1)).getAnnotations();
    const buttonId = (name: string, index: number): string => widgets.filter((widget) => widget.fieldName === name)[index].id;
    const values = { nom: "Zoé Dupré", accord: buttonId("accord", 0), civilite: buttonId("civilite", 1), pays: "Belgique" };
    const filled = await run(pdfForm, file, { values: JSON.stringify(values) });
    const form = (await PDFDocument.load(await filled.blob.arrayBuffer())).getForm();
    expect(form.getTextField("nom").getText()).toBe("Zoé Dupré");
    expect(form.getCheckBox("accord").isChecked()).toBe(true);
    expect(form.getRadioGroup("civilite").getSelected()).toBe("M");
    expect(form.getDropdown("pays").getSelected()).toEqual(["Belgique"]);

    const flat = await run(pdfForm, file, { values: JSON.stringify(values), flatten: true });
    expect((await PDFDocument.load(await flat.blob.arrayBuffer())).getForm().getFields()).toEqual([]);
  });

  it("says when a PDF has no field, or an answer cannot be written", async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    await expect(run(pdfForm, new File([(await doc.save()) as Uint8Array<ArrayBuffer>], "a.pdf"), { flatten: true })).rejects.toThrow(/pas de champ/);
    await expect(run(pdfForm, await makeForm(), { values: JSON.stringify({ nom: "日本" }) })).rejects.toThrow(/alphabet latin/);
  });
});

describe("encryption", () => {
  it("gives the file back with the password only", async () => {
    const secret = new File(["contenu privé"], "note.txt");
    const encrypted = await run(fileEncrypt, secret, { password: "quatre mots au hasard" });
    expect(encrypted.name).toBe("note.txt.age");
    const bytes = new Uint8Array(await encrypted.blob.arrayBuffer());
    expect(detectBytes(bytes, "sans-extension").format).toBe("age");
    expect(new TextDecoder("latin1").decode(bytes)).not.toContain("contenu");

    const file = new File([encrypted.blob], encrypted.name);
    const decrypted = await run(fileDecrypt, file, { password: "quatre mots au hasard" });
    expect([decrypted.name, await decrypted.blob.text()]).toEqual(["note.txt", "contenu privé"]);
    await expect(run(fileDecrypt, file, { password: "autre" })).rejects.toThrow(/Mot de passe incorrect/);
  }, 30_000);

  it("asks for a long password, typed twice", () => {
    expect(fileEncrypt.validate!([], { password: "court", confirmation: "court" })).toMatch(/12 caractères/);
    expect(fileEncrypt.validate!([], { password: "assez long pour ça", confirmation: "assez long pour ca" })).toMatch(/différents/);
    expect(fileEncrypt.validate!([], { password: "assez long pour ça", confirmation: "assez long pour ça" })).toBeUndefined();
  });
});

describe("QR codes", () => {
  it("writes what phones understand, with the special characters escaped", () => {
    expect(qrContent("Chez; moi", { type: "wifi", password: 'a:"b' })).toBe('WIFI:T:WPA;S:Chez\\; moi;P:a\\:\\"b;;');
    expect(qrContent("Café", { type: "wifi", password: "" })).toBe("WIFI:T:nopass;S:Café;;");
    expect(qrContent("Zoé Dupré", { type: "contact", phone: "0612345678" })).toBe("BEGIN:VCARD\r\nVERSION:3.0\r\nN:Zoé Dupré;;;;\r\nFN:Zoé Dupré\r\nTEL:0612345678\r\nEND:VCARD");
  });

  it("reads its own codes", () => {
    const text = "https://exemple.fr/été?a=1";
    const scale = 6;
    const cells = encodeQR(text, "raw", { ecc: "medium", border: 4 });
    const size = cells.length * scale;
    const data = new Uint8Array(size * size * 4).fill(255);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (cells[Math.floor(y / scale)]![Math.floor(x / scale)]) data.fill(0, (y * size + x) * 4, (y * size + x) * 4 + 3);
    expect(decodeQR({ width: size, height: size, data })).toBe(text);
  });
});

describe("photo to scan", () => {
  it("straightens a sheet seen at an angle and whitens its paper", () => {
    // A dark table with a grey sheet, darker on the right (a shadow), and one black mark in the middle of the sheet.
    const [width, height] = [200, 160];
    const corners: [[number, number], [number, number], [number, number], [number, number]] = [[40, 20], [170, 35], [180, 140], [25, 130]];
    const inside = (x: number, y: number) => corners.every(([ax, ay], index) => {
      const [bx, by] = corners[(index + 1) % 4]!;
      return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0;
    });
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.fill(inside(x, y) ? 200 - x / 3 : 30, (y * width + x) * 4, (y * width + x) * 4 + 3);
    for (let y = 78; y < 84; y++) for (let x = 100; x < 106; x++) data.fill(20, (y * width + x) * 4, (y * width + x) * 4 + 3);

    const page = flatten({ width, height, data }, corners);
    expect(page.width / page.height).toBeCloseTo(155 / 111, 1);
    clean(page, "black");
    const at = (u: number, v: number) => page.data[(Math.floor(v * page.height) * page.width + Math.floor(u * page.width)) * 4];
    for (const [u, v] of [[0.05, 0.05], [0.95, 0.05], [0.95, 0.95], [0.05, 0.95]] as const) expect(at(u, v)).toBe(255);
    expect(page.data.filter((value, index) => index % 4 === 0 && value === 0).length).toBeGreaterThan(15);
    expect(page.data.filter((value, index) => index % 4 === 0 && value === 0).length).toBeLessThan(100);
  });

  it("refuses corners that cross", () => {
    expect(isConvex([[0, 0], [1, 0], [1, 1], [0, 1]])).toBe(true);
    expect(isConvex([[0, 0], [1, 1], [1, 0], [0, 1]])).toBe(false);
  });
});

describe("workflows", () => {
  it("leave out the tools set up on the file itself", () => {
    expect(["pdf-redact", "pdf-edit", "pdf-form", "image-blur"].filter((id) => chainable(getOperation(id) as FileOperation))).toEqual([]);
    expect(chainable(getOperation("pdf-ocr") as FileOperation)).toBe(true);
  });
});
