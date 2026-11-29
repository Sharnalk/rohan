import { baseName } from "../../files/detect";
import { fileOption, type FileOperation, OperationError, stringOption } from "../types";
import { TIMESTAMP_AUTHORITIES } from "./timestamp";

export const pdfSign: FileOperation = {
  kind: "file",
  id: "pdf-sign",
  name: "Sign with a certificate",
  description:
    "Digital signature (PAdES) with your certificate file (.p12 / .pfx). Readers like Adobe Acrobat check who signed and that the PDF was not changed since.",
  category: "documents",
  aliases: ["digital signature", "electronic signature", "certificate signature", "pades", "esign", "sign pdf", "signature électronique", "p12", "pfx"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  // The page itself: B-T and B-LT reach the server relay, whose URL is relative to the page.
  runtime: "main",
  batch: "each",
  fields: [
    { kind: "file", key: "certificate", label: "Certificate", accept: ".p12,.pfx", required: true, help: "Read in your browser only. The key never leaves this page." },
    { kind: "text", key: "password", label: "Certificate password", default: "", secret: true },
    {
      kind: "select",
      key: "level",
      label: "Signature level",
      default: "B-B",
      choices: [
        { value: "B-B", label: "Basic (B-B) — no network" },
        { value: "B-T", label: "Timestamped (B-T) — proves when it was signed" },
        { value: "B-LT", label: "Long-term (B-LT) — checkable for years, offline" },
      ],
      help: "B-T and B-LT ask public services (timestamp authority, the CA's OCSP or CRL) through the rohan server. Only a hash of the signature and public certificate data are sent, never the document.",
    },
    {
      kind: "select",
      key: "tsa",
      label: "Timestamp authority",
      default: TIMESTAMP_AUTHORITIES[0]!.id,
      choices: TIMESTAMP_AUTHORITIES.map((authority) => ({ value: authority.id, label: authority.label })),
      visibleWhen: { level: ["B-T", "B-LT"] },
    },
    { kind: "text", key: "reason", label: "Reason", default: "", placeholder: "I approve this document" },
    { kind: "text", key: "location", label: "Location", default: "", placeholder: "Marseille" },
    { kind: "text", key: "contactInfo", label: "Contact", default: "" },
  ],
  validate(_files, options) {
    if (!fileOption(options, "certificate")) return "Choose your certificate file (.p12 or .pfx).";
  },
  async run([file], options, { progress }) {
    const { openPkcs12, signPdf } = await import("./pades");
    const level = stringOption(options, "level") as "B-B" | "B-T" | "B-LT";
    if (!["B-B", "B-T", "B-LT"].includes(level)) throw new OperationError("Unknown signature level.");
    const tsa = TIMESTAMP_AUTHORITIES.find((authority) => authority.id === stringOption(options, "tsa"));
    const { fetchPki } = await import("../../server/client");
    progress(undefined, "Opening the certificate");
    const certificate = new Uint8Array(await fileOption(options, "certificate")!.arrayBuffer());
    const identity = await openPkcs12(certificate, stringOption(options, "password"));
    progress(undefined, `Signing as ${identity.commonName || "the certificate holder"}`);
    const signed = await signPdf(new Uint8Array(await file!.arrayBuffer()), identity, {
      reason: stringOption(options, "reason").trim(),
      location: stringOption(options, "location").trim(),
      contactInfo: stringOption(options, "contactInfo").trim(),
    }, { level, tsaUrl: tsa?.url, fetchPki, progress: (label) => progress(undefined, label) });
    return [{ name: `${baseName(file!.name)}-signed.pdf`, blob: new Blob([signed as Uint8Array<ArrayBuffer>], { type: "application/pdf" }) }];
  },
};
