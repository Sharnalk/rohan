import type { PDFDict as PDFDictionary } from "pdf-lib";
import type { Certificate, SignedData } from "pkijs";
import { nameText } from "../system/certificate";
import { OperationError } from "../types";

/**
 * Checks the electronic signatures of a PDF: that the signed bytes did not change, and who the certificate names.
 * Not checked: whether the authority is on the European trust list, nor whether the certificate was revoked
 * (both need the network). The report says so.
 */

export interface SignatureReport {
  /** "timestamp": a timestamp over the whole document, that nobody signs. */
  kind: "signature" | "timestamp";
  /** The signed bytes are intact and the signature matches the certificate. */
  intact: boolean;
  /** Bytes were added to the file after this signature: another signature, validation data… or a change. */
  hasLaterChanges: boolean;
  signer?: string;
  issuer?: string;
  selfSigned?: boolean;
  validFrom?: Date;
  validTo?: Date;
  /** The certificate says that it is qualified (eIDAS), and that its key is in a certified device. */
  claimsQualified?: boolean;
  claimsQualifiedDevice?: boolean;
  /** From a timestamp authority: proven. */
  provenDate?: Date;
  /** Written by the signer's software: not proven. */
  claimedDate?: Date;
  reason?: string;
  location?: string;
}

const SIGNATURE_TIMESTAMP = "1.2.840.113549.1.9.16.2.14";
const TIMESTAMP_INFO = "1.2.840.113549.1.9.16.1.4";
const QC_STATEMENTS = "1.3.6.1.5.5.7.1.3";
/** DER of the statements 0.4.0.1862.1.1 (qualified certificate) and 0.4.0.1862.1.4 (key in a qualified device). */
const QC_COMPLIANCE = "0606 0400 8e46 0101".replaceAll(" ", "");
const QC_DEVICE = "0606 0400 8e46 0104".replaceAll(" ", "");

const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

export async function verifySignatures(file: Uint8Array): Promise<SignatureReport[]> {
  const { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString } = await import("pdf-lib");
  let doc;
  try {
    doc = await PDFDocument.load(file, { updateMetadata: false, ignoreEncryption: true });
  } catch {
    throw new OperationError("Ce fichier est endommagé ou n'est pas un vrai PDF.");
  }

  const reports: { end: number; report: SignatureReport }[] = [];
  const visit = async (dict: PDFDictionary) => {
    const range = dict.lookup(PDFName.of("ByteRange"));
    if (!(range instanceof PDFArray)) return;
    const numbers = range.asArray().map((entry) => (entry instanceof PDFNumber ? entry.asNumber() : NaN));
    const text = (key: string) => {
      const value = dict.lookup(PDFName.of(key));
      return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : undefined;
    };
    const date = dict.lookup(PDFName.of("M"));
    let claimedDate: Date | undefined;
    try {
      if (date instanceof PDFString || date instanceof PDFHexString) claimedDate = date.decodeDate();
    } catch {
      // A date nobody can read is no date.
    }
    const signature = await verifyOne(file, numbers);
    reports.push({ end: numbers[2]! + numbers[3]!, report: { ...signature, claimedDate, reason: text("Reason"), location: text("Location") } });
  };
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    await visit(object);
    // Some programs write the signature inside its form field instead of apart.
    const value = object.get(PDFName.of("V"));
    if (value instanceof PDFDict) await visit(value);
  }
  return reports.sort((a, b) => a.end - b.end).map(({ report }) => report);
}

async function verifyOne(file: Uint8Array, [start, length, next, rest]: number[]): Promise<SignatureReport> {
  const pkijs = await import("pkijs");
  const asn1js = await import("asn1js");
  const broken: SignatureReport = { kind: "signature", intact: false, hasLaterChanges: false };

  // The only bytes left out must be the signature itself, between < and >: anything else could hide a change.
  const isWellFormed = start === 0 && length! > 0 && next! > length! && next! + rest! <= file.length && file[length!] === 0x3c && file[next! - 1] === 0x3e;
  if (!isWellFormed) return broken;
  const hex = new TextDecoder("latin1").decode(file.subarray(length! + 1, next! - 1)).replace(/\s/g, "");
  if (hex === "" || hex.length % 2 || /[^0-9a-f]/i.test(hex)) return broken;
  const der = Uint8Array.from(hex.match(/../g)!, (pair) => parseInt(pair, 16));
  const content = new Uint8Array(length! + rest!);
  content.set(file.subarray(0, length!), 0);
  content.set(file.subarray(next!, next! + rest!), length!);
  // A line break at the end is harmless.
  const hasLaterChanges = new TextDecoder("latin1").decode(file.subarray(next! + rest!)).trim() !== "";

  let signed: SignedData;
  try {
    // The hole is longer than the signature: fromBER ignores the zeros that follow it.
    const contentInfo = new pkijs.ContentInfo({ schema: asn1js.fromBER(der).result });
    signed = new pkijs.SignedData({ schema: contentInfo.content });
  } catch {
    return { ...broken, hasLaterChanges };
  }
  const kind = signed.encapContentInfo.eContentType === TIMESTAMP_INFO ? "timestamp" : "signature";
  const { verified, certificate } = await check(signed, content.buffer);
  const provenDate = kind === "timestamp" ? await timestampDate(signed) : await signatureTimestamp(signed);
  if (!certificate) return { kind, intact: verified, hasLaterChanges, provenDate };

  const statements = certificate.extensions?.find((extension) => extension.extnID === QC_STATEMENTS)?.extnValue.valueBlock.valueHexView;
  return {
    kind,
    intact: verified,
    hasLaterChanges,
    signer: nameText(certificate.subject),
    issuer: nameText(certificate.issuer),
    selfSigned: certificate.subject.isEqual(certificate.issuer),
    validFrom: certificate.notBefore.value,
    validTo: certificate.notAfter.value,
    claimsQualified: statements ? toHex(statements).includes(QC_COMPLIANCE) : false,
    claimsQualifiedDevice: statements ? toHex(statements).includes(QC_DEVICE) : false,
    provenDate,
  };
}

async function check(signed: SignedData, data: ArrayBuffer): Promise<{ verified: boolean; certificate?: Certificate }> {
  try {
    const result = await signed.verify({ signer: 0, data, checkChain: false, extendedMode: true });
    return { verified: result.signatureVerified === true, certificate: result.signerCertificate ?? undefined };
  } catch (error) {
    // The error still carries the certificate, to say whose signature is broken.
    return { verified: false, certificate: (error as { signerCertificate?: Certificate | null }).signerCertificate ?? undefined };
  }
}

async function timestampDate(token: SignedData): Promise<Date | undefined> {
  const pkijs = await import("pkijs");
  const info = token.encapContentInfo.eContent;
  return info ? pkijs.TSTInfo.fromBER(info.getValue()).genTime : undefined;
}

/** The date given by a timestamp authority, only when its token is valid and covers this very signature. */
async function signatureTimestamp(signed: SignedData): Promise<Date | undefined> {
  const pkijs = await import("pkijs");
  const signer = signed.signerInfos[0];
  const attribute = signer?.unsignedAttrs?.attributes.find(({ type }) => type === SIGNATURE_TIMESTAMP);
  if (!signer || !attribute) return undefined;
  try {
    const token = new pkijs.SignedData({ schema: new pkijs.ContentInfo({ schema: attribute.values[0] }).content });
    const { verified } = await check(token, new Uint8Array(signer.signature.valueBlock.valueHexView).buffer);
    return verified ? await timestampDate(token) : undefined;
  } catch {
    return undefined;
  }
}
