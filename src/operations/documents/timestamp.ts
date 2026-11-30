/**
 * Signature timestamp (RFC 3161), for PAdES B-T.
 *
 * A timestamp authority (TSA) signs "this hash existed at this time". The hash sent is the one of the signature
 * value: the TSA never sees the document, only 32 bytes derived from it. The token it returns is stored in the
 * signature as the unsigned attribute signature-time-stamp, which proves the signature existed before that time
 * (and so before the certificate expired or was revoked).
 */

import { OperationError } from "../types";

/** Sends a request to a PKI service (TSA, OCSP, CRL, CA) and returns the answer. GET when there is no body. */
export type PkiFetch = (url: string, body?: Uint8Array, contentType?: string) => Promise<Uint8Array>;

export interface TimestampAuthority {
  id: string;
  label: string;
  url: string;
}

/**
 * Free public TSAs, all answering RFC 3161 requests without an account. None of them is a *qualified* eIDAS
 * timestamp service: a qualified one is paid (a contract with a qualified trust service provider).
 */
export const TIMESTAMP_AUTHORITIES: TimestampAuthority[] = [
  { id: "sectigo", label: "Sectigo", url: "https://timestamp.sectigo.com" },
  { id: "digicert", label: "DigiCert", url: "http://timestamp.digicert.com" },
];

const OID = {
  sha256: "2.16.840.1.101.3.4.2.1",
  signatureTimeStampToken: "1.2.840.113549.1.9.16.2.14",
  tstInfo: "1.2.840.113549.1.9.16.1.4",
};

function equalBytes(a: ArrayBuffer | Uint8Array, b: ArrayBuffer | Uint8Array): boolean {
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  return x.length === y.length && x.every((byte, index) => byte === y[index]);
}

/**
 * Asks the TSA for a token over `data` (SHA-256), checks that the token answers this request
 * (same hash, same nonce, valid TSA signature) and returns it as a ContentInfo, with the time it gives.
 */
export async function requestTimestamp(data: Uint8Array<ArrayBuffer>, tsaUrl: string, fetchPki: PkiFetch) {
  const pkijs = await import("pkijs");
  const asn1js = await import("asn1js");

  const hash = await crypto.subtle.digest("SHA-256", data);
  const nonce = crypto.getRandomValues(new Uint8Array(8));
  nonce[0] = nonce[0]! & 0x7f; // positive INTEGER
  const request = new pkijs.TimeStampReq({
    version: 1,
    messageImprint: new pkijs.MessageImprint({
      // With an explicit NULL parameter, as OpenSSL writes it: some TSAs drop requests without it.
      hashAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: OID.sha256, algorithmParams: new asn1js.Null() }),
      hashedMessage: new asn1js.OctetString({ valueHex: hash }),
    }),
    nonce: new asn1js.Integer({ valueHex: nonce }),
    certReq: true, // the token carries the TSA certificate, so that it can be verified later
  });

  const answer = await fetchPki(tsaUrl, new Uint8Array(request.toSchema().toBER(false)), "application/timestamp-query");
  let response;
  try {
    response = pkijs.TimeStampResp.fromBER(answer as Uint8Array<ArrayBuffer>);
  } catch {
    throw new OperationError("L'autorité d'horodatage a envoyé une réponse illisible.");
  }
  // 0 = granted, 1 = granted with modifications.
  if (response.status.status > 1 || !response.timeStampToken) {
    const reason = response.status.statusStrings?.map((text) => text.valueBlock.value).join(" ") ?? "";
    throw new OperationError(`L'autorité d'horodatage a refusé la demande${reason ? ` : ${reason}` : ""}.`);
  }

  const token = response.timeStampToken;
  const signedData = new pkijs.SignedData({ schema: token.content });
  const content = signedData.encapContentInfo;
  if (content.eContentType !== OID.tstInfo || !content.eContent) throw new OperationError("Le jeton d'horodatage n'est pas valide.");
  const info = pkijs.TSTInfo.fromBER(content.eContent.getValue());
  if (!equalBytes(info.messageImprint.hashedMessage.getValue(), hash)) throw new OperationError("L'horodatage porte sur une autre empreinte.");
  if (!info.nonce || !equalBytes(info.nonce.valueBlock.valueHexView, nonce)) throw new OperationError("L'horodatage répond à une autre demande.");
  // For a timestamp token, pkijs checks the TSA signature and that the token covers `data` (the timestamped bytes).
  const verified = await signedData.verify({ signer: 0, checkChain: false, data: data.buffer }).catch(() => false);
  if (!verified) throw new OperationError("La signature de l'autorité d'horodatage n'est pas valide.");

  return { token, time: info.genTime, certificates: (signedData.certificates ?? []).filter((cert) => cert instanceof pkijs.Certificate) };
}

/**
 * Adds a signature timestamp to a CMS signature (DER of its ContentInfo) and returns the new DER.
 * The signed attributes do not change, so the signature itself stays valid.
 */
export async function timestampSignature(cmsDer: Uint8Array<ArrayBuffer>, tsaUrl: string, fetchPki: PkiFetch) {
  const pkijs = await import("pkijs");
  const contentInfo = pkijs.ContentInfo.fromBER(cmsDer);
  const signedData = new pkijs.SignedData({ schema: contentInfo.content });
  const signerInfo = signedData.signerInfos[0]!;
  const signatureValue = new Uint8Array(signerInfo.signature.valueBlock.valueHexView);

  const timestamp = await requestTimestamp(signatureValue, tsaUrl, fetchPki);
  signerInfo.unsignedAttrs = new pkijs.SignedAndUnsignedAttributes({
    type: 1,
    attributes: [new pkijs.Attribute({ type: OID.signatureTimeStampToken, values: [timestamp.token.toSchema()] })],
  });
  const result = new pkijs.ContentInfo({ contentType: contentInfo.contentType, content: signedData.toSchema(true) });
  return { der: new Uint8Array(result.toSchema().toBER(false)), time: timestamp.time, tsaCertificates: timestamp.certificates };
}
