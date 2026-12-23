import { baseName } from "../../files/detect";
import { fileOption, type FileOperation, OperationError, stringOption } from "../types";
import { TIMESTAMP_AUTHORITIES } from "./timestamp";

export const pdfSign: FileOperation = {
  kind: "file",
  id: "pdf-sign",
  name: "Signer un PDF",
  description:
    "Signature électronique (PAdES), avec ou sans fichier de certificat (.p12 / .pfx). Les lecteurs comme Adobe Acrobat détectent toute modification du PDF après la signature.",
  category: "documents",
  aliases: ["signature électronique", "signer pdf", "digital signature", "electronic signature", "certificate signature", "pades", "esign", "sign pdf", "signature électronique", "p12", "pfx"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  // The page itself: B-T and B-LT reach the server relay, whose URL is relative to the page.
  runtime: "main",
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "identity",
      label: "Identité",
      default: "self",
      choices: [
        { value: "self", label: "Sans certificat — clé créée dans votre navigateur" },
        { value: "p12", label: "Mon certificat (.p12 / .pfx)" },
      ],
    },
    { kind: "text", key: "name", label: "Votre nom", default: "", placeholder: "Rohan Kishibe", visibleWhen: { identity: "self" } },
    { kind: "file", key: "certificate", label: "Certificat", accept: ".p12,.pfx", required: true, help: "Lu uniquement dans votre navigateur. La clé ne quitte jamais cette page.", visibleWhen: { identity: "p12" } },
    { kind: "text", key: "password", label: "Mot de passe du certificat", default: "", secret: true, visibleWhen: { identity: "p12" } },
    {
      kind: "select",
      key: "level",
      label: "Date et durée de vérification",
      default: "B-B",
      choices: [
        { value: "B-B", label: "De base (B-B) — sans réseau" },
        { value: "B-T", label: "Horodatée (B-T) — prouve la date de signature" },
        { value: "B-LT", label: "Long terme (B-LT) — vérifiable des années, hors ligne" },
      ],
      help: "Sans effet sur le niveau légal. B-T et B-LT interrogent des services publics (horodatage, OCSP ou CRL de l'autorité) via le serveur rohan. Seuls une empreinte de la signature et des données publiques du certificat sont envoyées, jamais le document.",
    },
    {
      kind: "select",
      key: "tsa",
      label: "Autorité d'horodatage",
      default: TIMESTAMP_AUTHORITIES[0]!.id,
      choices: TIMESTAMP_AUTHORITIES.map((authority) => ({ value: authority.id, label: authority.label })),
      visibleWhen: { level: ["B-T", "B-LT"] },
    },
    { kind: "text", key: "reason", label: "Motif", default: "", placeholder: "J'approuve ce document" },
    { kind: "text", key: "location", label: "Lieu", default: "", placeholder: "Marseille" },
    { kind: "text", key: "contactInfo", label: "Contact", default: "" },
  ],
  validate(_files, options) {
    if (stringOption(options, "identity") === "self") {
      if (!stringOption(options, "name").trim()) return "Indiquez votre nom : il sera inscrit dans la signature.";
    } else if (!fileOption(options, "certificate")) {
      return "Choisissez votre fichier de certificat (.p12 ou .pfx).";
    }
  },
  async run([file], options, { progress }) {
    const { createIdentity, openPkcs12, signPdf } = await import("./pades");
    const level = stringOption(options, "level") as "B-B" | "B-T" | "B-LT";
    if (!["B-B", "B-T", "B-LT"].includes(level)) throw new OperationError("Niveau de signature inconnu.");
    const tsa = TIMESTAMP_AUTHORITIES.find((authority) => authority.id === stringOption(options, "tsa"));
    const { fetchPki } = await import("../../server/client");
    progress(undefined, "Ouverture du certificat");
    const identity = stringOption(options, "identity") === "self"
      ? await createIdentity(stringOption(options, "name").trim())
      : await openPkcs12(new Uint8Array(await fileOption(options, "certificate")!.arrayBuffer()), stringOption(options, "password"));
    progress(undefined, `Signature au nom de ${identity.commonName || "titulaire du certificat"}`);
    const signed = await signPdf(new Uint8Array(await file!.arrayBuffer()), identity, {
      reason: stringOption(options, "reason").trim(),
      location: stringOption(options, "location").trim(),
      contactInfo: stringOption(options, "contactInfo").trim(),
    }, { level, tsaUrl: tsa?.url, fetchPki, progress: (label) => progress(undefined, label) });
    return [{ name: `${baseName(file!.name)}-signe.pdf`, blob: new Blob([signed as Uint8Array<ArrayBuffer>], { type: "application/pdf" }) }];
  },
};
