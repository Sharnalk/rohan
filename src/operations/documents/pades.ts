/**
 * PAdES digital signature (ETSI EN 319 142, baseline B-B) with a certificate from a PKCS#12 file (.p12 / .pfx),
 * or with a self-signed one made on the spot (createIdentity).
 *
 * How a signed PDF works: the signature dictionary holds a /Contents hole and a /ByteRange that lists every
 * byte of the file except that hole. The CMS signature (CAdES) covers the SHA-256 of those bytes, so any
 * later change to the file breaks it.
 *
 * 1. pdf-lib adds an invisible signature field whose /Contents is a run of zeros and whose /ByteRange
 *    is a placeholder of fixed width.
 * 2. Once saved, the hole's position is known: the real /ByteRange is written over the placeholder.
 * 3. The bytes around the hole are hashed and signed (pkijs, WebCrypto) with the signed attributes PAdES needs:
 *    content type, message digest and signing-certificate-v2. No signing time: PAdES puts it in /M.
 * 4. The DER of the signature is written into the hole as hex.
 *
 * Levels (ETSI EN 319 142-1):
 * - B-B: the signature alone.
 * - B-T: + a timestamp from a timestamp authority (timestamp.ts): proves when it was signed.
 * - B-LT: + the certificates and revocation answers needed to check it offline, in a /DSS (validation-data.ts, dss.ts).
 *
 * The private key never leaves this page: node-forge opens the PKCS#12 file (it knows the older encryptions
 * WebCrypto lacks), then the key is imported into WebCrypto as non-extractable.
 */

import type { PDFDocument } from "pdf-lib";
import { OperationError } from "../types";
import { appendDss } from "./dss";
import { type PkiFetch, timestampSignature } from "./timestamp";
import { collectValidationData } from "./validation-data";

/** Room kept for the signature, in bytes: a signer chain of several CAs plus a timestamp token and its chain. */
const SIGNATURE_SIZE = 32768;
const BYTE_RANGE_PLACEHOLDER = "**********";

const OID = {
  data: "1.2.840.113549.1.7.1",
  signedData: "1.2.840.113549.1.7.2",
  contentType: "1.2.840.113549.1.9.3",
  messageDigest: "1.2.840.113549.1.9.4",
  signingCertificateV2: "1.2.840.113549.1.9.16.2.47",
  rsa: "1.2.840.113549.1.1.1",
  ec: "1.2.840.10045.2.1",
};

const CURVES: Record<string, string> = {
  "1.2.840.10045.3.1.7": "P-256",
  "1.3.132.0.34": "P-384",
  "1.3.132.0.35": "P-521",
};

export interface SignerIdentity {
  privateKey: CryptoKey;
  /** DER of the signer certificate first, then the rest of the chain found in the file. */
  certificates: Uint8Array<ArrayBuffer>[];
  commonName: string;
  notAfter: Date;
}

export type SignatureLevel = "B-B" | "B-T" | "B-LT";

export interface SignatureOptions {
  level: SignatureLevel;
  /** Timestamp authority, for B-T and B-LT. */
  tsaUrl?: string;
  /** Network access to the PKI services (TSA, OCSP, CRL, CA), for B-T and B-LT. */
  fetchPki?: PkiFetch;
  progress?: (label: string) => void;
}

export interface SignatureInfo {
  reason?: string;
  location?: string;
  contactInfo?: string;
}

function toBinaryString(bytes: Uint8Array): string {
  let text = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return text;
}

function fromBinaryString(text: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index++) bytes[index] = text.charCodeAt(index);
  return bytes;
}

/** Opens a .p12 / .pfx file: its private key and its certificates. */
export async function openPkcs12(bytes: Uint8Array, password: string): Promise<SignerIdentity> {
  const { default: forge } = await import("node-forge");
  const pkijs = await import("pkijs");

  let p12;
  try {
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(toBinaryString(bytes)), false, password);
  } catch {
    throw new OperationError("Mot de passe incorrect, ou le fichier n'est pas un certificat PKCS#12 (.p12 / .pfx).");
  }

  const keyBags = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag!] ?? []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag!] ?? []),
  ];
  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag!] ?? [];
  const keyBag = keyBags[0];
  if (!keyBag) throw new OperationError("Ce fichier n'a pas de clé privée : il permet de vérifier des signatures, pas d'en faire.");
  if (certBags.length === 0) throw new OperationError("Ce fichier ne contient pas de certificat.");

  // forge parses RSA keys and certificates; other kinds (EC) stay as ASN.1, which is fine: only the DER is needed.
  const keyDer = fromBinaryString(forge.asn1.toDer(
    keyBag.key ? forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(keyBag.key)) : keyBag.asn1!,
  ).getBytes());
  const certs = certBags.map((bag) => ({
    der: fromBinaryString(forge.asn1.toDer(bag.cert ? forge.pki.certificateToAsn1(bag.cert) : bag.asn1!).getBytes()),
    keyId: bag.attributes.localKeyId?.[0] as string | undefined,
  }));

  // The signer certificate shares the key's localKeyId; otherwise it is the one that issued no other certificate.
  const keyId = keyBag.attributes.localKeyId?.[0] as string | undefined;
  const parsed = certs.map((cert) => ({ ...cert, cert: pkijs.Certificate.fromBER(cert.der) }));
  const issuerOfAnother = (candidate: (typeof parsed)[number]) =>
    parsed.some((other) => other !== candidate && other.cert.issuer.isEqual(candidate.cert.subject));
  const signer = parsed.find((cert) => keyId && cert.keyId === keyId) ?? parsed.find((cert) => !issuerOfAnother(cert)) ?? parsed[0]!;

  const keyInfo = pkijs.PrivateKeyInfo.fromBER(keyDer);
  const algorithmId = keyInfo.privateKeyAlgorithm.algorithmId;
  let algorithm: RsaHashedImportParams | EcKeyImportParams;
  if (algorithmId === OID.rsa) {
    algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  } else if (algorithmId === OID.ec) {
    const curveOid = (keyInfo.privateKeyAlgorithm.algorithmParams as { valueBlock: { toString(): string } } | undefined)
      ?.valueBlock.toString();
    const namedCurve = curveOid ? CURVES[curveOid] : undefined;
    if (!namedCurve) throw new OperationError("Cette courbe elliptique n'est pas prise en charge (P-256, P-384 et P-521 le sont).");
    algorithm = { name: "ECDSA", namedCurve };
  } else {
    throw new OperationError("Ce type de clé n'est pas pris en charge : les clés RSA et à courbe elliptique (ECDSA) le sont.");
  }
  const privateKey = await crypto.subtle.importKey("pkcs8", keyDer, algorithm, false, ["sign"]);

  const commonName = String(
    signer.cert.subject.typesAndValues.find((entry) => entry.type === "2.5.4.3")?.value.valueBlock.value ?? "",
  );
  return {
    privateKey,
    certificates: [signer.der, ...parsed.filter((cert) => cert !== signer).map((cert) => cert.der)],
    commonName,
    notAfter: signer.cert.notAfter.value,
  };
}

/**
 * A new key with a self-signed certificate in the user's name, for people without a .p12 file.
 * It proves that the PDF did not change, not who signed: no authority vouches for the name.
 * shortcut: a new key for each signature, never stored; keep it in IndexedDB if readers must recognise the same signer twice.
 */
export async function createIdentity(commonName: string): Promise<SignerIdentity> {
  const pkijs = await import("pkijs");
  const asn1js = await import("asn1js");
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);

  const certificate = new pkijs.Certificate({ version: 2 }); // 2 = X.509 v3
  const serial = crypto.getRandomValues(new Uint8Array(16));
  serial[0] = (serial[0]! & 0x7f) | 0x40; // positive, without a leading zero byte
  certificate.serialNumber = new asn1js.Integer({ valueHex: serial });
  for (const name of [certificate.subject, certificate.issuer]) {
    name.typesAndValues.push(new pkijs.AttributeTypeAndValue({ type: "2.5.4.3", value: new asn1js.Utf8String({ value: commonName }) }));
  }
  const notAfter = new Date();
  notAfter.setFullYear(notAfter.getFullYear() + 10);
  // One hour in the past: the reader's clock may be late.
  certificate.notBefore.value = new Date(Date.now() - 3_600_000);
  certificate.notAfter.value = notAfter;
  // Key usage: digitalSignature + nonRepudiation (the two highest bits).
  const keyUsage = new asn1js.BitString({ valueHex: new Uint8Array([0xc0]), unusedBits: 6 });
  certificate.extensions = [
    new pkijs.Extension({ extnID: "2.5.29.15", critical: true, extnValue: keyUsage.toBER(false) }),
  ];
  await certificate.subjectPublicKeyInfo.importKey(keys.publicKey);
  await certificate.sign(keys.privateKey, "SHA-256");

  return { privateKey: keys.privateKey, certificates: [new Uint8Array(certificate.toSchema().toBER(false))], commonName, notAfter };
}

/** Adds the invisible signature field, with placeholders for /ByteRange and /Contents. */
async function addSignaturePlaceholder(doc: PDFDocument, identity: SignerIdentity, info: SignatureInfo): Promise<void> {
  const { PDFArray, PDFHexString, PDFName, PDFNumber, PDFString } = await import("pdf-lib");
  const context = doc.context;

  const byteRange = PDFArray.withContext(context);
  byteRange.push(PDFNumber.of(0));
  for (let index = 0; index < 3; index++) byteRange.push(PDFName.of(BYTE_RANGE_PLACEHOLDER));

  const signature = context.obj({
    Type: "Sig",
    Filter: "Adobe.PPKLite",
    SubFilter: "ETSI.CAdES.detached",
  });
  signature.set(PDFName.of("ByteRange"), byteRange);
  signature.set(PDFName.of("Contents"), PDFHexString.of("0".repeat(SIGNATURE_SIZE * 2)));
  signature.set(PDFName.of("M"), PDFString.fromDate(new Date()));
  if (identity.commonName) signature.set(PDFName.of("Name"), PDFHexString.fromText(identity.commonName));
  if (info.reason) signature.set(PDFName.of("Reason"), PDFHexString.fromText(info.reason));
  if (info.location) signature.set(PDFName.of("Location"), PDFHexString.fromText(info.location));
  if (info.contactInfo) signature.set(PDFName.of("ContactInfo"), PDFHexString.fromText(info.contactInfo));
  const signatureRef = context.register(signature);

  const page = doc.getPage(0);
  const form = doc.getForm();
  const widget = context.obj({
    Type: "Annot",
    Subtype: "Widget",
    FT: "Sig",
    Rect: [0, 0, 0, 0],
    F: 132, // print + locked
  });
  widget.set(PDFName.of("T"), PDFString.of(`Signature${form.getFields().length + 1}`));
  widget.set(PDFName.of("V"), signatureRef);
  widget.set(PDFName.of("P"), page.ref);
  const widgetRef = context.register(widget);

  page.node.addAnnot(widgetRef);
  form.acroForm.addField(widgetRef);
  form.acroForm.dict.set(PDFName.of("SigFlags"), PDFNumber.of(3)); // signatures exist + append only
}

/** The CMS SignedData (CAdES detached) over `content`, as DER. */
async function createCms(content: Uint8Array<ArrayBuffer>, identity: SignerIdentity): Promise<Uint8Array> {
  const pkijs = await import("pkijs");
  const asn1js = await import("asn1js");

  const certificates = identity.certificates.map((der) => pkijs.Certificate.fromBER(der));
  const signer = certificates[0]!;
  const digest = await crypto.subtle.digest("SHA-256", content);
  const certificateHash = await crypto.subtle.digest("SHA-256", identity.certificates[0]!);

  // SigningCertificateV2 { certs: [ ESSCertIDv2 { certHash, issuerSerial } ] }: hash algorithm SHA-256 is the default.
  const signingCertificateV2 = new asn1js.Sequence({
    value: [
      new asn1js.Sequence({
        value: [
          new asn1js.Sequence({
            value: [
              new asn1js.OctetString({ valueHex: certificateHash }),
              new asn1js.Sequence({
                value: [
                  new pkijs.GeneralNames({ names: [new pkijs.GeneralName({ type: 4, value: signer.issuer })] }).toSchema(),
                  signer.serialNumber,
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const signedData = new pkijs.SignedData({
    version: 1,
    encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: OID.data }),
    certificates,
    signerInfos: [
      new pkijs.SignerInfo({
        version: 1,
        sid: new pkijs.IssuerAndSerialNumber({ issuer: signer.issuer, serialNumber: signer.serialNumber }),
        signedAttrs: new pkijs.SignedAndUnsignedAttributes({
          type: 0,
          attributes: [
            new pkijs.Attribute({ type: OID.contentType, values: [new asn1js.ObjectIdentifier({ value: OID.data })] }),
            new pkijs.Attribute({ type: OID.messageDigest, values: [new asn1js.OctetString({ valueHex: digest })] }),
            new pkijs.Attribute({ type: OID.signingCertificateV2, values: [signingCertificateV2] }),
          ],
        }),
      }),
    ],
  });
  await signedData.sign(identity.privateKey, 0, "SHA-256");

  const contentInfo = new pkijs.ContentInfo({ contentType: OID.signedData, content: signedData.toSchema(true) });
  return new Uint8Array(contentInfo.toSchema().toBER(false));
}

/** Signs a PDF. Returns the bytes of the signed file. */
export async function signPdf(
  pdfBytes: Uint8Array,
  identity: SignerIdentity,
  info: SignatureInfo,
  options: SignatureOptions = { level: "B-B" },
): Promise<Uint8Array> {
  const progress = options.progress ?? (() => {});
  if (options.level !== "B-B" && (!options.tsaUrl || !options.fetchPki)) throw new Error("B-T and B-LT need a timestamp authority.");
  if (identity.notAfter.getTime() < Date.now()) {
    throw new OperationError(`Ce certificat a expiré le ${identity.notAfter.toLocaleDateString("fr-FR")}.`);
  }
  const text = new TextDecoder("latin1").decode(pdfBytes);
  // pdf-lib rewrites the whole file: an existing signature would no longer match its bytes.
  if (text.includes("/ByteRange")) {
    throw new OperationError("Ce PDF est déjà signé : le signer à nouveau ici casserait la signature existante.");
  }

  const { PDFDocument } = await import("pdf-lib");
  let doc;
  try {
    doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
  } catch {
    throw new OperationError("Ce PDF est protégé par un mot de passe ou endommagé : il ne peut pas être signé.");
  }
  await addSignaturePlaceholder(doc, identity, info);
  const bytes = await doc.save({ useObjectStreams: false });

  // 2. Locate the hole and write the real /ByteRange over its placeholder, padded to the same width.
  const saved = new TextDecoder("latin1").decode(bytes);
  const holeStart = saved.indexOf(`<${"0".repeat(SIGNATURE_SIZE * 2)}>`);
  const holeEnd = holeStart + SIGNATURE_SIZE * 2 + 2;
  // /ByteRange is written before /Contents in the same dictionary, and it is the only one (checked above).
  const rangeStart = saved.indexOf("[", saved.lastIndexOf("/ByteRange", holeStart));
  const rangeEnd = saved.indexOf("]", rangeStart) + 1;
  if (holeStart < 0 || rangeStart < 0 || !saved.slice(rangeStart, rangeEnd).includes(BYTE_RANGE_PLACEHOLDER)) {
    throw new Error("Signature placeholder not found.");
  }
  const range = `[0 ${holeStart} ${holeEnd} ${bytes.length - holeEnd}]`;
  const width = rangeEnd - rangeStart;
  if (range.length > width) throw new Error("ByteRange placeholder too small.");
  bytes.set(new TextEncoder().encode(range.padEnd(width, " ")), rangeStart);

  // 3. Sign every byte but the hole.
  const content = new Uint8Array(bytes.length - (holeEnd - holeStart));
  content.set(bytes.subarray(0, holeStart), 0);
  content.set(bytes.subarray(holeEnd), holeStart);
  let cms = await createCms(content, identity);
  let tsaCertificates: import("pkijs").Certificate[] = [];
  if (options.level !== "B-B") {
    progress("Demande de l'horodatage");
    const timestamped = await timestampSignature(cms as Uint8Array<ArrayBuffer>, options.tsaUrl!, options.fetchPki!);
    cms = timestamped.der;
    tsaCertificates = timestamped.tsaCertificates;
  }
  if (cms.length > SIGNATURE_SIZE) throw new OperationError("Les chaînes de certificats sont trop longues pour tenir dans la signature.");

  // 4. Fill the hole (after "<") with the hex of the signature; the remaining zeros are padding.
  const hex = Array.from(cms, (byte) => byte.toString(16).padStart(2, "0")).join("");
  bytes.set(new TextEncoder().encode(hex), holeStart + 1);
  if (options.level !== "B-LT") return bytes;

  // 5. B-LT: the validation data of the signer's chain and of the timestamp authority's chain.
  const pkijs = await import("pkijs");
  const signerChain = identity.certificates.map((der) => pkijs.Certificate.fromBER(der));
  const tsaSigner = tsaCertificates.find((cert) => cert.extensions?.some((extension) => extension.extnID === "2.5.29.37")) ?? tsaCertificates[0];
  const chains = [signerChain, ...(tsaSigner ? [[tsaSigner, ...tsaCertificates.filter((cert) => cert !== tsaSigner)]] : [])];
  const data = await collectValidationData(chains, options.fetchPki!, progress);
  progress("Ajout des données de validation");
  return appendDss(bytes, data);
}
