import { baseName } from "../../files/detect";
import { type FileOperation, OperationError, type Options, stringOption, type TextOperation } from "../types";
import { READABLE } from "./image-operations";
import { toCanvas } from "./transform";

/** Wi-Fi codes give a meaning to these characters. */
const escapeWifi = (text: string) => text.replace(/[\\;,:"]/g, "\\$&");
const escapeContact = (text: string) => text.replace(/[\\;,]/g, "\\$&");

/** What the code contains, for phones to act on: open the link, join the network, save the contact. */
export function qrContent(input: string, options: Options): string {
  const text = input.trim();
  const field = (key: string) => stringOption(options, key).trim();
  if (options.type === "wifi") {
    // The password is kept as typed: a space at its end counts.
    const password = stringOption(options, "password");
    return `WIFI:T:${password ? "WPA" : "nopass"};S:${escapeWifi(text)};${password ? `P:${escapeWifi(password)};` : ""};`;
  }
  if (options.type === "contact") {
    const lines = [["TEL", field("phone")], ["EMAIL", field("email")], ["ORG", field("company")]] as const;
    return ["BEGIN:VCARD", "VERSION:3.0", `N:${escapeContact(text)};;;;`, `FN:${escapeContact(text)}`,
      ...lines.filter(([, value]) => value).map(([key, value]) => `${key}:${escapeContact(value)}`), "END:VCARD"].join("\r\n");
  }
  return text;
}

export const qrCreate: TextOperation = {
  kind: "text",
  id: "qr-create",
  name: "Créer un QR code",
  description: "QR code pour un lien, un texte, un réseau Wi-Fi ou un contact, en SVG ou PNG. Il ne passe par aucun site : il n'expire jamais.",
  category: "images",
  aliases: ["qr code generator", "qrcode", "wifi qr code", "vcard qr", "générateur qr code", "make qr"],
  inputLabel: "Lien, texte, nom du réseau Wi-Fi ou nom du contact",
  outputSyntax: "svg",
  outputName: () => "qr-code.svg",
  fields: [
    {
      kind: "select",
      key: "type",
      label: "Contenu",
      default: "text",
      choices: [
        { value: "text", label: "Lien ou texte" },
        { value: "wifi", label: "Réseau Wi-Fi" },
        { value: "contact", label: "Contact" },
      ],
    },
    { kind: "text", key: "password", label: "Mot de passe du Wi-Fi", default: "", help: "Vide pour un réseau ouvert.", visibleWhen: { type: "wifi" } },
    { kind: "text", key: "phone", label: "Téléphone", default: "", visibleWhen: { type: "contact" } },
    { kind: "text", key: "email", label: "E-mail", default: "", visibleWhen: { type: "contact" } },
    { kind: "text", key: "company", label: "Entreprise", default: "", visibleWhen: { type: "contact" } },
  ],
  async run(input, options) {
    const { encodeQR } = await import("qr");
    try {
      return encodeQR(qrContent(input, options), "svg", { ecc: "medium", border: 4 });
    } catch {
      throw new OperationError("Ce texte est trop long pour un QR code (environ 2 300 caractères au maximum).");
    }
  },
};

/** Sides tried in turn, in pixels: large codes read better small, small codes in a big photo need the detail. */
const READ_SIZES = [1000, 2000, 500];

export const qrRead: FileOperation = {
  kind: "file",
  id: "qr-read",
  name: "Lire un QR code",
  description: "Voir ce que contient un QR code à partir d'une photo ou d'une capture d'écran, avant de l'ouvrir.",
  category: "images",
  aliases: ["scan qr code", "read qr", "decode qr", "lire qrcode", "décoder qr code"],
  inputs: READABLE,
  outputs: ["txt"],
  runtime: "main",
  batch: "each",
  fields: [],
  async run([file]) {
    const { default: decodeQR } = await import("qr/decode.js");
    for (const size of READ_SIZES) {
      const canvas = await toCanvas(file!, size);
      try {
        const text = decodeQR(canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height));
        return [{ name: `${baseName(file!.name)}-qr.txt`, blob: new Blob([text], { type: "text/plain;charset=utf-8" }) }];
      } catch {
        // Not readable at this size: try the next one.
      } finally {
        canvas.width = 0;
      }
    }
    throw new OperationError("Aucun QR code lisible dans cette image. Recadrez-la autour du code, ou prenez une photo plus nette.");
  },
};
