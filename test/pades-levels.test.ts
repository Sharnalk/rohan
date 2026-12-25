import * as asn1js from "asn1js";
import forge from "node-forge";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import * as pkijs from "pkijs";
import { describe, expect, it } from "vitest";
import { openPkcs12, signPdf } from "../src/operations/documents/pades";
import type { PkiFetch } from "../src/operations/documents/timestamp";

/**
 * A small offline PKI: a root CA, a signer and a timestamp authority it issued, a CRL, and a fake network
 * that serves the TSA, the root certificate (CA issuers URL) and the CRL.
 */

const RSA = { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" };
const URLS = { tsa: "http://tsa.test/", root: "http://ca.test/root.cer", crl: "http://crl.test/root.crl" };

function name(commonName: string): pkijs.RelativeDistinguishedNames {
  return new pkijs.RelativeDistinguishedNames({
    typesAndValues: [new pkijs.AttributeTypeAndValue({ type: "2.5.4.3", value: new asn1js.Utf8String({ value: commonName }) })],
  });
}

function extension(extnID: string, value: { toSchema(): asn1js.AsnType }, critical = false): pkijs.Extension {
  return new pkijs.Extension({ extnID, critical, extnValue: value.toSchema().toBER(false) });
}

async function certificate(options: {
  serial: number;
  subject: string;
  issuer: string;
  keys: CryptoKeyPair;
  issuerKey: CryptoKey;
  ca?: boolean;
  timestamping?: boolean;
}): Promise<pkijs.Certificate> {
  const cert = new pkijs.Certificate();
  cert.version = 2;
  cert.serialNumber = new asn1js.Integer({ value: options.serial });
  cert.subject = name(options.subject);
  cert.issuer = name(options.issuer);
  cert.notBefore.value = new Date(Date.now() - 86_400_000);
  cert.notAfter.value = new Date(Date.now() + 365 * 86_400_000);
  cert.extensions = [extension("2.5.29.19", new pkijs.BasicConstraints({ cA: options.ca ?? false }), true)];
  if (!options.ca) {
    cert.extensions.push(
      extension("2.5.29.31", new pkijs.CRLDistributionPoints({
        distributionPoints: [new pkijs.DistributionPoint({ distributionPoint: [new pkijs.GeneralName({ type: 6, value: URLS.crl })] })],
      })),
      extension("1.3.6.1.5.5.7.1.1", new pkijs.InfoAccess({
        accessDescriptions: [new pkijs.AccessDescription({ accessMethod: "1.3.6.1.5.5.7.48.2", accessLocation: new pkijs.GeneralName({ type: 6, value: URLS.root }) })],
      })),
    );
  }
  if (options.timestamping) cert.extensions.push(extension("2.5.29.37", new pkijs.ExtKeyUsage({ keyPurposes: ["1.3.6.1.5.5.7.3.8"] }), true));
  await cert.subjectPublicKeyInfo.importKey(options.keys.publicKey);
  await cert.sign(options.issuerKey, "SHA-256");
  return pkijs.Certificate.fromBER(cert.toSchema().toBER(false));
}

async function makePki() {
  const [rootKeys, signerKeys, tsaKeys] = await Promise.all([1, 2, 3].map(() => crypto.subtle.generateKey(RSA, true, ["sign", "verify"]) as Promise<CryptoKeyPair>));
  const root = await certificate({ serial: 1, subject: "Test Root CA", issuer: "Test Root CA", keys: rootKeys!, issuerKey: rootKeys!.privateKey, ca: true });
  const signer = await certificate({ serial: 2, subject: "Jane Signer", issuer: "Test Root CA", keys: signerKeys!, issuerKey: rootKeys!.privateKey });
  const tsa = await certificate({ serial: 3, subject: "Test TSA", issuer: "Test Root CA", keys: tsaKeys!, issuerKey: rootKeys!.privateKey, timestamping: true });

  const crl = new pkijs.CertificateRevocationList();
  crl.version = 1;
  crl.issuer = root.subject;
  crl.thisUpdate = new pkijs.Time({ type: 0, value: new Date() });
  crl.nextUpdate = new pkijs.Time({ type: 0, value: new Date(Date.now() + 7 * 86_400_000) });
  await crl.sign(rootKeys!.privateKey, "SHA-256");

  // The signer's .p12 holds its certificate only: the root must be fetched from the CA issuers URL.
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", signerKeys!.privateKey));
  const binary = (bytes: ArrayBuffer | Uint8Array) => String.fromCharCode(...new Uint8Array(bytes));
  const forgeKey = forge.pki.privateKeyFromAsn1(forge.asn1.fromDer(binary(pkcs8)));
  const forgeCert = forge.pki.certificateFromAsn1(forge.asn1.fromDer(binary(signer.toSchema().toBER(false))));
  const p12 = forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(forgeKey, [forgeCert], "pw", { algorithm: "aes256" })).getBytes();

  const requests: string[] = [];
  const fetchPki: PkiFetch = async (url, body) => {
    requests.push(url);
    if (url === URLS.root) return new Uint8Array(root.toSchema().toBER(false));
    if (url === URLS.crl) return new Uint8Array(crl.toSchema().toBER(false));
    if (url === URLS.tsa) return timestampResponse(body!, tsa, tsaKeys!.privateKey);
    throw new Error(`unexpected URL ${url}`);
  };
  return { root, p12: Uint8Array.from(p12, (char) => char.charCodeAt(0)), fetchPki, requests };
}

/** What a real TSA does: sign a TSTInfo over the requested hash, with the request's nonce. */
async function timestampResponse(requestDer: Uint8Array, tsa: pkijs.Certificate, key: CryptoKey): Promise<Uint8Array> {
  const request = pkijs.TimeStampReq.fromBER(requestDer as Uint8Array<ArrayBuffer>);
  const info = new pkijs.TSTInfo({
    version: 1,
    policy: "1.2.3.4.1",
    messageImprint: request.messageImprint,
    serialNumber: new asn1js.Integer({ value: 42 }),
    genTime: new Date(),
    nonce: request.nonce,
  });
  const infoDer = info.toSchema().toBER(false);
  const signedData = new pkijs.SignedData({
    version: 3,
    encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: "1.2.840.113549.1.9.16.1.4", eContent: new asn1js.OctetString({ valueHex: infoDer }) }),
    certificates: [tsa],
    signerInfos: [
      new pkijs.SignerInfo({
        version: 1,
        sid: new pkijs.IssuerAndSerialNumber({ issuer: tsa.issuer, serialNumber: tsa.serialNumber }),
        signedAttrs: new pkijs.SignedAndUnsignedAttributes({
          type: 0,
          attributes: [
            new pkijs.Attribute({ type: "1.2.840.113549.1.9.3", values: [new asn1js.ObjectIdentifier({ value: "1.2.840.113549.1.9.16.1.4" })] }),
            new pkijs.Attribute({ type: "1.2.840.113549.1.9.4", values: [new asn1js.OctetString({ valueHex: await crypto.subtle.digest("SHA-256", infoDer) })] }),
          ],
        }),
      }),
    ],
  });
  // pkijs turns eContent into a constructed OCTET STRING; real TSAs write it primitive (DER), as validators expect.
  signedData.encapContentInfo.eContent = new asn1js.OctetString({ valueHex: infoDer });
  await signedData.sign(key, 0, "SHA-256");
  const response = new pkijs.TimeStampResp({
    status: new pkijs.PKIStatusInfo({ status: 0 }),
    timeStampToken: new pkijs.ContentInfo({ contentType: "1.2.840.113549.1.7.2", content: signedData.toSchema(true) }),
  });
  return new Uint8Array(response.toSchema().toBER(false));
}

async function makePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([300, 300]).drawText("Contract", { x: 50, y: 150 });
  return doc.save();
}

/** The CMS signature of a signed PDF and the bytes it covers. */
function readSignature(signed: Uint8Array) {
  const text = new TextDecoder("latin1").decode(signed);
  const range = /\/ByteRange \[(\d+) (\d+) (\d+) (\d+)\s*\]/.exec(text)!.slice(1).map(Number);
  const content = new Uint8Array(range[1]! + range[3]!);
  content.set(signed.subarray(0, range[1]!), 0);
  content.set(signed.subarray(range[2]!, range[2]! + range[3]!), range[1]!);
  // With its padding zeros: a signature may itself end with a zero, so they cannot be told apart. The parser stops at the end.
  const hex = text.slice(range[1]! + 1, range[2]! - 1);
  const der = Uint8Array.from(hex.match(/../g)!, (pair) => parseInt(pair, 16));
  return { range, content, signedData: new pkijs.SignedData({ schema: pkijs.ContentInfo.fromBER(der).content }) };
}

describe("PAdES levels", () => {
  it("B-T: adds a verified signature timestamp", async () => {
    const pki = await makePki();
    const identity = await openPkcs12(pki.p12, "pw");
    const signed = await signPdf(await makePdf(), identity, {}, { level: "B-T", tsaUrl: URLS.tsa, fetchPki: pki.fetchPki });

    const { content, signedData, range } = readSignature(signed);
    expect(range[2]! + range[3]!).toBe(signed.length);
    expect(await signedData.verify({ signer: 0, data: content.buffer, checkChain: false })).toBe(true);
    const unsigned = signedData.signerInfos[0]!.unsignedAttrs!.attributes;
    expect(unsigned.map((attribute) => attribute.type)).toEqual(["1.2.840.113549.1.9.16.2.14"]);
    // The token is over the hash of the signature value.
    const token = new pkijs.SignedData({ schema: new pkijs.ContentInfo({ schema: unsigned[0]!.values[0] }).content });
    const info = pkijs.TSTInfo.fromBER(token.encapContentInfo.eContent!.getValue());
    const expected = await crypto.subtle.digest("SHA-256", signedData.signerInfos[0]!.signature.valueBlock.valueHexView.slice());
    expect(new Uint8Array(info.messageImprint.hashedMessage.getValue())).toEqual(new Uint8Array(expected));
    expect(pki.requests).toEqual([URLS.tsa]);
  }, 60_000);

  it("B-LT: appends a DSS with the chains and the CRL, without touching the signed bytes", async () => {
    const pki = await makePki();
    const identity = await openPkcs12(pki.p12, "pw");
    const signed = await signPdf(await makePdf(), identity, {}, { level: "B-LT", tsaUrl: URLS.tsa, fetchPki: pki.fetchPki });
    if (process.env.PADES_OUT) {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(`${process.env.PADES_OUT}/b-lt.pdf`, signed);
      writeFileSync(`${process.env.PADES_OUT}/root.der`, new Uint8Array(pki.root.toSchema().toBER(false)));
    }

    const { content, signedData, range } = readSignature(signed);
    expect(range[2]! + range[3]!).toBeLessThan(signed.length); // the DSS comes after the signed range
    expect(await signedData.verify({ signer: 0, data: content.buffer, checkChain: false })).toBe(true);

    const doc = await PDFDocument.load(signed);
    const dss = doc.catalog.lookup(PDFName.of("DSS"), PDFDict);
    const count = (key: string) => dss.lookupMaybe(PDFName.of(key), PDFArray)?.size() ?? 0;
    expect(count("Certs")).toBe(3); // signer, root, TSA
    expect(count("CRLs")).toBe(1); // one CRL shared by the signer and the TSA
    const crlStream = doc.context.lookup(dss.lookup(PDFName.of("CRLs"), PDFArray).get(0)) as PDFRawStream;
    expect(() => pkijs.CertificateRevocationList.fromBER(crlStream.contents.slice())).not.toThrow();
    // The update is incremental: the original file is a prefix of the new one.
    expect(new TextDecoder("latin1").decode(signed).match(/%%EOF/g)).toHaveLength(2);
    expect(pki.requests).toContain(URLS.root);
  }, 60_000);

  it("B-LT fails clearly without revocation information", async () => {
    const pki = await makePki();
    const identity = await openPkcs12(pki.p12, "pw");
    const offline: PkiFetch = (url, body, type) => (url === URLS.crl ? Promise.reject(new Error("down")) : pki.fetchPki(url, body, type));
    await expect(signPdf(await makePdf(), identity, {}, { level: "B-LT", tsaUrl: URLS.tsa, fetchPki: offline })).rejects.toThrow(/Aucune information de révocation/);
  }, 60_000);
});
