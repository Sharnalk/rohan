/**
 * Validation data for PAdES B-LT: everything a reader needs to check the signature years later, offline,
 * even once the certificates have expired or the CA's servers are gone.
 *
 * For every certificate of the signer's chain and of the timestamp authority's chain:
 * - the issuer certificate, downloaded from the "CA issuers" URL of the certificate when the chain is incomplete;
 * - a revocation answer: OCSP first (small, fresh), the CRL of the CA otherwise.
 * Root certificates are trust anchors: they need no revocation answer.
 */

import type { Certificate } from "pkijs";
import { OperationError } from "../types";
import type { PkiFetch } from "./timestamp";

const OID = {
  authorityInfoAccess: "1.3.6.1.5.5.7.1.1",
  crlDistributionPoints: "2.5.29.31",
  ocsp: "1.3.6.1.5.5.7.48.1",
  caIssuers: "1.3.6.1.5.5.7.48.2",
};

export interface ValidationData {
  certificates: Uint8Array[];
  ocsps: Uint8Array[];
  crls: Uint8Array[];
}

function der(certificate: Certificate): Uint8Array {
  return new Uint8Array(certificate.toSchema().toBER(false));
}

function subjectName(certificate: Certificate): string {
  const commonName = certificate.subject.typesAndValues.find((entry) => entry.type === "2.5.4.3");
  return String(commonName?.value.valueBlock.value ?? "a certificate");
}

function isCa(certificate: Certificate): boolean {
  const constraints = certificate.extensions?.find((extension) => extension.extnID === "2.5.29.19")?.parsedValue as { cA?: boolean } | undefined;
  return constraints?.cA === true;
}

function isSelfIssued(certificate: Certificate): boolean {
  return certificate.subject.isEqual(certificate.issuer);
}

/** URLs of an extension of the certificate: AIA (by access method) or CRL distribution points. */
function urls(certificate: Certificate, extension: string, accessMethod?: string): string[] {
  const found = certificate.extensions?.find((candidate) => candidate.extnID === extension)?.parsedValue as
    | { accessDescriptions?: { accessMethod: string; accessLocation: { type: number; value: unknown } }[]; distributionPoints?: { distributionPoint?: unknown }[] }
    | undefined;
  if (!found) return [];
  const names: { type: number; value: unknown }[] = accessMethod
    ? (found.accessDescriptions ?? []).filter((entry) => entry.accessMethod === accessMethod).map((entry) => entry.accessLocation)
    : (found.distributionPoints ?? []).flatMap((point) => (Array.isArray(point.distributionPoint) ? (point.distributionPoint as { type: number; value: unknown }[]) : []));
  // GeneralName type 6 = URI. Only http(s): LDAP is not reachable from here.
  return names.filter((name) => name.type === 6 && typeof name.value === "string" && /^https?:\/\//i.test(name.value)).map((name) => name.value as string);
}

/** Finds the issuer among the known certificates, or downloads it from the "CA issuers" URL. */
async function findIssuer(certificate: Certificate, known: Certificate[], fetchPki: PkiFetch): Promise<Certificate | undefined> {
  const pkijs = await import("pkijs");
  const local = known.find((candidate) => candidate !== certificate && candidate.subject.isEqual(certificate.issuer));
  if (local) return local;
  for (const url of urls(certificate, OID.authorityInfoAccess, OID.caIssuers)) {
    try {
      const bytes = (await fetchPki(url)) as Uint8Array<ArrayBuffer>;
      // Either a DER certificate or a PKCS#7 "certs-only" bundle (.p7c).
      let candidates: Certificate[];
      try {
        candidates = [pkijs.Certificate.fromBER(bytes)];
      } catch {
        const signedData = new pkijs.SignedData({ schema: pkijs.ContentInfo.fromBER(bytes).content });
        candidates = (signedData.certificates ?? []).filter((cert) => cert instanceof pkijs.Certificate);
      }
      const issuer = candidates.find((candidate) => candidate.subject.isEqual(certificate.issuer));
      if (issuer) return issuer;
    } catch {
      // Try the next URL.
    }
  }
  return undefined;
}

/** An OCSP answer for `certificate`, or undefined when there is no responder or it fails. */
async function fetchOcsp(certificate: Certificate, issuer: Certificate, fetchPki: PkiFetch): Promise<{ response: Uint8Array; certificates: Certificate[] } | undefined> {
  const pkijs = await import("pkijs");
  for (const url of urls(certificate, OID.authorityInfoAccess, OID.ocsp)) {
    try {
      const request = new pkijs.OCSPRequest();
      // SHA-1 CertID: the only one every responder understands (RFC 5019).
      await request.createForCertificate(certificate, { hashAlgorithm: "SHA-1", issuerCertificate: issuer });
      const bytes = (await fetchPki(url, new Uint8Array(request.toSchema(true).toBER(false)), "application/ocsp-request")) as Uint8Array<ArrayBuffer>;
      const response = pkijs.OCSPResponse.fromBER(bytes);
      if (response.responseStatus.valueBlock.valueDec !== 0 || !response.responseBytes) continue;
      const basic = pkijs.BasicOCSPResponse.fromBER(response.responseBytes.response.valueBlock.valueHexView.slice());
      const status = await basic.getCertificateStatus(certificate, issuer);
      if (!status.isForCertificate) continue;
      if (status.status === 1) throw new OperationError(`Le certificat « ${subjectName(certificate)} » est révoqué.`);
      return { response: bytes, certificates: basic.certs ?? [] };
    } catch (error) {
      if (error instanceof OperationError) throw error;
    }
  }
  return undefined;
}

/**
 * OCSP for a certificate whose issuer certificate is out of reach (a cross-certified root: “Sectigo Root R46”
 * signed by USERTrust). An OCSP request only needs the hashes of the issuer's name and key: the name is in the
 * certificate, and its Authority Key Identifier is the SHA-1 of the issuer's key. The answer cannot be checked here
 * without the issuer, but the validator holds that issuer as a trust anchor and checks it.
 */
async function fetchOcspWithoutIssuer(certificate: Certificate, fetchPki: PkiFetch): Promise<Uint8Array | undefined> {
  const pkijs = await import("pkijs");
  const asn1js = await import("asn1js");
  const authorityKey = certificate.extensions?.find((extension) => extension.extnID === "2.5.29.35")?.parsedValue as
    | { keyIdentifier?: { valueBlock: { valueHexView: Uint8Array } } }
    | undefined;
  const keyHash = authorityKey?.keyIdentifier?.valueBlock.valueHexView;
  if (!keyHash || keyHash.length !== 20) return undefined;
  const nameHash = await crypto.subtle.digest("SHA-1", certificate.issuer.toSchema().toBER(false));
  const certId = new pkijs.CertID({
    hashAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: "1.3.14.3.2.26", algorithmParams: new asn1js.Null() }),
    issuerNameHash: new asn1js.OctetString({ valueHex: nameHash }),
    issuerKeyHash: new asn1js.OctetString({ valueHex: keyHash.slice() }),
    serialNumber: certificate.serialNumber,
  });
  const request = new pkijs.OCSPRequest();
  request.tbsRequest.requestList = [new pkijs.Request({ reqCert: certId })];

  for (const url of urls(certificate, OID.authorityInfoAccess, OID.ocsp)) {
    try {
      const bytes = (await fetchPki(url, new Uint8Array(request.toSchema(true).toBER(false)), "application/ocsp-request")) as Uint8Array<ArrayBuffer>;
      const response = pkijs.OCSPResponse.fromBER(bytes);
      if (response.responseStatus.valueBlock.valueDec !== 0 || !response.responseBytes) continue;
      const basic = pkijs.BasicOCSPResponse.fromBER(response.responseBytes.response.valueBlock.valueHexView.slice());
      const serial = new Uint8Array(certificate.serialNumber.valueBlock.valueHexView);
      const single = basic.tbsResponseData.responses.find((entry) => {
        const other = new Uint8Array(entry.certID.serialNumber.valueBlock.valueHexView);
        return other.length === serial.length && other.every((byte, index) => byte === serial[index]);
      });
      if (!single) continue;
      // certStatus: [0] good, [1] revoked, [2] unknown.
      const status = (single.certStatus as { idBlock: { tagNumber: number } }).idBlock.tagNumber;
      if (status === 1) throw new OperationError(`Le certificat « ${subjectName(certificate)} » est révoqué.`);
      if (status === 0) return bytes;
    } catch (error) {
      if (error instanceof OperationError) throw error;
    }
  }
  return undefined;
}

/** shortcut: CRLs above this size are skipped (some CAs publish CRLs of tens of MB); OCSP covers those CAs. */
const MAX_CRL_BYTES = 10 * 1024 * 1024;

async function fetchCrl(certificate: Certificate, fetchPki: PkiFetch): Promise<Uint8Array | undefined> {
  const pkijs = await import("pkijs");
  for (const url of urls(certificate, OID.crlDistributionPoints)) {
    try {
      const bytes = (await fetchPki(url)) as Uint8Array<ArrayBuffer>;
      if (bytes.length > MAX_CRL_BYTES) continue;
      const crl = pkijs.CertificateRevocationList.fromBER(bytes);
      const serial = new Uint8Array(certificate.serialNumber.valueBlock.valueHexView);
      const revoked = crl.revokedCertificates?.some((entry) => {
        const other = new Uint8Array(entry.userCertificate.valueBlock.valueHexView);
        return other.length === serial.length && other.every((byte, index) => byte === serial[index]);
      });
      if (revoked) throw new OperationError(`Le certificat « ${subjectName(certificate)} » est révoqué.`);
      return bytes;
    } catch (error) {
      if (error instanceof OperationError) throw error;
    }
  }
  return undefined;
}

/**
 * Gathers the validation data of the given chains. `chains` start with the certificate to check
 * (signer, TSA), followed by whatever other certificates are known (from the .p12 or the timestamp token).
 */
export async function collectValidationData(chains: Certificate[][], fetchPki: PkiFetch, progress: (label: string) => void): Promise<ValidationData> {
  const data: ValidationData = { certificates: [], ocsps: [], crls: [] };
  const seen = new Set<string>();
  const addCertificate = (certificate: Certificate) => {
    const bytes = der(certificate);
    const key = Array.from(bytes.subarray(-32), (byte) => byte.toString(16)).join("");
    if (seen.has(key)) return false;
    seen.add(key);
    data.certificates.push(bytes);
    return true;
  };

  for (const [first, ...others] of chains) {
    const known = [first!, ...others];
    let certificate: Certificate | undefined = first;
    // Walk up to the root, 10 levels at most (real chains have 2 to 4).
    for (let depth = 0; certificate && depth < 10; depth++) {
      if (!addCertificate(certificate)) break; // already handled with another chain
      if (isSelfIssued(certificate)) break; // root: trust anchor, no revocation answer
      progress(`Données de validation de ${subjectName(certificate)}`);
      const issuer = await findIssuer(certificate, known, fetchPki);
      // A CA that publishes no URL for its issuer is a cross-certified root (Sectigo's “Root R46” signed by USERTrust…):
      // validators hold it, or its self-signed twin, as a trust anchor.
      if (!issuer && isCa(certificate) && urls(certificate, OID.authorityInfoAccess, OID.caIssuers).length === 0) {
        // Its revocation status still matters to validators that trust the upper root: add it when the CA answers.
        const ocsp = await fetchOcspWithoutIssuer(certificate, fetchPki);
        if (ocsp) data.ocsps.push(ocsp);
        break;
      }
      if (!issuer) throw new OperationError(`Émetteur introuvable pour « ${subjectName(certificate)} » : la chaîne est incomplète.`);
      known.push(issuer);

      const ocsp = await fetchOcsp(certificate, issuer, fetchPki);
      if (ocsp) {
        data.ocsps.push(ocsp.response);
        for (const responder of ocsp.certificates) addCertificate(responder);
      } else {
        const crl = await fetchCrl(certificate, fetchPki);
        if (!crl) {
          throw new OperationError(
            `Aucune information de révocation pour « ${subjectName(certificate)} » (ni OCSP ni CRL joignable). Le niveau long terme (B-LT) en a besoin ; B-T fonctionne sans.`,
          );
        }
        // CAs share one CRL for all the certificates they issued: keep it once.
        if (!data.crls.some((other) => other.length === crl.length && other.every((byte, index) => byte === crl[index]))) data.crls.push(crl);
      }
      certificate = issuer;
    }
  }
  return data;
}
