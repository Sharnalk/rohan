/**
 * Adds a Document Security Store (/DSS, PAdES B-LT) to a signed PDF, as an *incremental update*:
 * new objects, a new catalog and a new cross-reference section are appended after %%EOF.
 * The bytes covered by the signature are not touched, so it stays valid; readers see the DSS as an allowed change.
 */

import type { PDFRef } from "pdf-lib";
import type { ValidationData } from "./validation-data";

function ascii(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export async function appendDss(signed: Uint8Array, data: ValidationData): Promise<Uint8Array> {
  const { PDFDocument, PDFName, PDFRawStream, PDFArray } = await import("pdf-lib");
  // Read only: pdf-lib gives the object numbers, the catalog and the trailer of the signed file.
  const doc = await PDFDocument.load(signed, { updateMetadata: false });
  const context = doc.context;

  const written: { ref: PDFRef; object: { sizeInBytes(): number; copyBytesInto(buffer: Uint8Array, offset: number): number } }[] = [];
  const streams = (items: Uint8Array[]) => {
    const array = PDFArray.withContext(context);
    for (const bytes of items) {
      const stream = PDFRawStream.of(context.obj({ Length: bytes.length }), bytes);
      const ref = context.register(stream);
      written.push({ ref, object: stream });
      array.push(ref);
    }
    return array;
  };

  const dss = context.obj({});
  if (data.certificates.length) dss.set(PDFName.of("Certs"), streams(data.certificates));
  if (data.ocsps.length) dss.set(PDFName.of("OCSPs"), streams(data.ocsps));
  if (data.crls.length) dss.set(PDFName.of("CRLs"), streams(data.crls));
  const dssRef = context.register(dss);
  written.push({ ref: dssRef, object: dss });

  // The catalog is rewritten with the same object number, now pointing to the DSS.
  const catalogRef = context.trailerInfo.Root as PDFRef;
  doc.catalog.set(PDFName.of("DSS"), dssRef);
  written.push({ ref: catalogRef, object: doc.catalog });

  // Serialise the objects after the end of the file, noting where each one starts.
  const text = new TextDecoder("latin1").decode(signed.subarray(Math.max(0, signed.length - 1024)));
  const previousXref = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)?.[1]);
  if (!Number.isFinite(previousXref)) throw new Error("No startxref at the end of the signed PDF.");

  const chunks: Uint8Array[] = [ascii(signed[signed.length - 1] === 0x0a ? "" : "\n")];
  let offset = signed.length + chunks[0]!.length;
  const offsets = new Map<number, number>();
  for (const { ref, object } of written) {
    const header = ascii(`${ref.objectNumber} 0 obj\n`);
    const body = new Uint8Array(object.sizeInBytes());
    object.copyBytesInto(body, 0);
    const footer = ascii("\nendobj\n");
    offsets.set(ref.objectNumber, offset);
    chunks.push(header, body, footer);
    offset += header.length + body.length + footer.length;
  }

  // Cross-reference section: one subsection per run of consecutive object numbers.
  const numbers = [...offsets.keys()].sort((a, b) => a - b);
  let xref = "xref\n";
  for (let index = 0; index < numbers.length; ) {
    let end = index;
    while (end + 1 < numbers.length && numbers[end + 1] === numbers[end]! + 1) end++;
    xref += `${numbers[index]} ${end - index + 1}\n`;
    for (let entry = index; entry <= end; entry++) xref += `${String(offsets.get(numbers[entry]!)).padStart(10, "0")} 00000 n \n`;
    index = end + 1;
  }
  const trailer = context.obj({ Size: context.largestObjectNumber + 1, Prev: previousXref });
  trailer.set(PDFName.of("Root"), catalogRef);
  if (context.trailerInfo.Info) trailer.set(PDFName.of("Info"), context.trailerInfo.Info);
  if (context.trailerInfo.ID) trailer.set(PDFName.of("ID"), context.trailerInfo.ID);
  chunks.push(ascii(`${xref}trailer\n${trailer.toString()}\nstartxref\n${offset}\n%%EOF\n`));

  const result = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, signed.length));
  result.set(signed, 0);
  let position = signed.length;
  for (const chunk of chunks) {
    result.set(chunk, position);
    position += chunk.length;
  }
  return result;
}
