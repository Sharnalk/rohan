import { baseName } from "../../files/detect";
import { locale, t } from "../../i18n";
import { type FileOperation, OperationError } from "../types";
import type { SignatureReport } from "./verify-signature";

const VALIDATOR_URL = "https://ec.europa.eu/digital-building-blocks/DSS/webapp-demo/validation";

export const pdfVerify: FileOperation = {
  kind: "file",
  id: "pdf-verify",
  name: "Vérifier la signature d'un PDF",
  description: "Savoir qui a signé un PDF, quand, et si le fichier a changé depuis. Le PDF reste dans votre navigateur.",
  category: "documents",
  aliases: ["verify pdf signature", "check signature", "validate signature", "vérifier signature", "signature valide", "is pdf signed", "pades"],
  inputs: ["pdf"],
  outputs: ["txt"],
  // The page itself: the report is written in the language of the page.
  runtime: "main",
  batch: "each",
  fields: [],
  async run([file]) {
    const { verifySignatures } = await import("./verify-signature");
    const reports = await verifySignatures(new Uint8Array(await file!.arrayBuffer()));
    if (reports.length === 0) throw new OperationError("Ce PDF n'a aucune signature électronique. Une signature dessinée ou scannée est une image : elle ne peut pas être vérifiée.");
    const text = [
      file!.name,
      ...reports.map((report, index) => describe(report, index + 1, reports.length)),
      t("Non vérifié : si l'autorité est agréée en Europe, et si le certificat a été révoqué. Pour un contrôle complet : {url}", { url: VALIDATOR_URL }),
    ].join("\n\n");
    return [{ name: `${baseName(file!.name)}-signatures.txt`, blob: new Blob([`${text}\n`], { type: "text/plain;charset=utf-8" }) }];
  },
};

function describe(report: SignatureReport, number: number, count: number): string {
  const day = (date: Date) => date.toLocaleDateString(locale(), { dateStyle: "long" });
  const moment = (date: Date) => date.toLocaleString(locale(), { dateStyle: "long", timeStyle: "medium" });
  const signedAt = report.provenDate ?? report.claimedDate;
  const isOutsideValidity = signedAt && report.validFrom && report.validTo && (signedAt < report.validFrom || signedAt > report.validTo);

  const lines = [
    report.kind === "timestamp" ? t("Horodatage {number}/{count}", { number, count }) : t("Signature {number}/{count}", { number, count }),
    report.intact ? `✔ ${t("Intacte : la partie signée n'a pas changé.")}` : `✘ ${t("INVALIDE : le contenu a changé depuis la signature, ou la signature est abîmée.")}`,
    report.hasLaterChanges && `⚠ ${t("Le fichier a été complété après cette signature : autre signature, données de validation ou modification. Demandez la version d'origine en cas de doute.")}`,
    report.signer && `${t("Signataire")} : ${report.signer}`,
    report.selfSigned
      ? `⚠ ${t("Identité non garantie : la personne a créé son certificat elle-même.")}`
      : report.issuer && `${t("Nom garanti par l'autorité")} : ${report.issuer}`,
    report.claimsQualified && (report.claimsQualifiedDevice
      ? t("Le certificat se déclare qualifié (eIDAS), avec sa clé dans un dispositif certifié.")
      : t("Le certificat se déclare qualifié (eIDAS).")),
    report.provenDate
      ? `${t("Date prouvée par horodatage")} : ${moment(report.provenDate)}`
      : report.claimedDate && `${t("Date déclarée par le signataire, non prouvée")} : ${moment(report.claimedDate)}`,
    report.validFrom && report.validTo && `${t("Certificat valable")} : ${day(report.validFrom)} → ${day(report.validTo)}`,
    isOutsideValidity && `⚠ ${t("La date de signature est hors de la période de validité du certificat.")}`,
    report.reason && `${t("Motif")} : ${report.reason}`,
    report.location && `${t("Lieu")} : ${report.location}`,
  ];
  return lines.filter(Boolean).join("\n");
}
