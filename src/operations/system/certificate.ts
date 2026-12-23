import type { Certificate } from "pkijs";
import { base64ToBytes } from "../data/text-operations";
import { OperationError } from "../types";
import { formatIp } from "./ip";

/** Short names of the parts of a certificate's subject and issuer. */
const NAMES: Record<string, string> = {
  "2.5.4.3": "CN", "2.5.4.6": "C", "2.5.4.7": "L", "2.5.4.8": "ST", "2.5.4.10": "O", "2.5.4.11": "OU", "2.5.4.5": "serialNumber", "1.2.840.113549.1.9.1": "email",
};
const ALGORITHMS: Record<string, string> = {
  "1.2.840.113549.1.1.1": "RSA", "1.2.840.10045.2.1": "ECDSA", "1.3.101.112": "Ed25519",
  "1.2.840.113549.1.1.5": "SHA-1 with RSA", "1.2.840.113549.1.1.11": "SHA-256 with RSA", "1.2.840.113549.1.1.12": "SHA-384 with RSA", "1.2.840.113549.1.1.13": "SHA-512 with RSA",
  "1.2.840.113549.1.1.10": "RSA-PSS", "1.2.840.10045.4.3.2": "ECDSA with SHA-256", "1.2.840.10045.4.3.3": "ECDSA with SHA-384", "1.2.840.10045.4.3.4": "ECDSA with SHA-512",
};

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(":").toUpperCase();

export function nameText(name: Certificate["subject"]): string {
  return name.typesAndValues.map((entry) => `${NAMES[entry.type] ?? entry.type}=${String(entry.value.valueBlock.value)}`).join(", ");
}

/** The sites, addresses and mailboxes the certificate is valid for. */
function alternativeNames(certificate: Certificate): string[] {
  const extension = certificate.extensions?.find((candidate) => candidate.extnID === "2.5.29.17");
  const names = (extension?.parsedValue as { altNames?: { type: number; value: unknown }[] } | undefined)?.altNames ?? [];
  return names.flatMap(({ type, value }) => {
    if (typeof value === "string") return [value]; // DNS name, email, URI
    if (type !== 7) return [];
    const bytes = (value as { valueBlock: { valueHexView: Uint8Array } }).valueBlock.valueHexView;
    return [formatIp({ version: bytes.length === 4 ? 4 : 6, value: BigInt(`0x${hex(bytes).replaceAll(":", "")}`) })];
  });
}

/** Reads every certificate of a PEM text (a server often sends its whole chain). */
export async function describeCertificates(pem: string): Promise<Record<string, unknown>[]> {
  const blocks = [...pem.matchAll(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/g)];
  if (blocks.length === 0) throw new OperationError("Collez un certificat PEM : il commence par -----BEGIN CERTIFICATE-----.");
  const pkijs = await import("pkijs");
  return Promise.all(blocks.map(async ([, body]) => {
    const der = base64ToBytes(body!) as Uint8Array<ArrayBuffer>;
    let certificate: Certificate;
    try {
      certificate = pkijs.Certificate.fromBER(der);
    } catch {
      throw new OperationError("Ce certificat est abîmé ou incomplet.");
    }
    const { notBefore, notAfter, subjectPublicKeyInfo, signatureAlgorithm } = certificate;
    const now = Date.now();
    return {
      subject: nameText(certificate.subject),
      issuer: nameText(certificate.issuer),
      selfSigned: certificate.subject.isEqual(certificate.issuer),
      validFrom: notBefore.value.toISOString(),
      validTo: notAfter.value.toISOString(),
      status: now < notBefore.value.getTime() ? "not yet valid" : now > notAfter.value.getTime() ? "expired" : "in its validity period",
      alternativeNames: alternativeNames(certificate),
      publicKey: ALGORITHMS[subjectPublicKeyInfo.algorithm.algorithmId] ?? subjectPublicKeyInfo.algorithm.algorithmId,
      signature: ALGORITHMS[signatureAlgorithm.algorithmId] ?? signatureAlgorithm.algorithmId,
      serialNumber: hex(certificate.serialNumber.valueBlock.valueHexView),
      sha256Fingerprint: hex(new Uint8Array(await crypto.subtle.digest("SHA-256", der))),
    };
  }));
}
