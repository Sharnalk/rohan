import { type FileOperation, OperationError, stringOption } from "../types";

/** The age format (age-encryption.org): open, audited, with programs for every system. rohan is not needed to open the file. */
const EXTENSION = ".age";

export const fileEncrypt: FileOperation = {
  kind: "file",
  id: "file-encrypt",
  name: "Chiffrer un fichier",
  description: "Protéger n'importe quel fichier par un mot de passe avant de l'envoyer. Format ouvert age, lisible aussi sans rohan.",
  category: "archives",
  aliases: ["encrypt file", "password protect file", "chiffrement", "crypter", "secure file", "age", "aes", "protéger un fichier"],
  inputs: ["*"],
  outputs: ["age"],
  runtime: "worker",
  batch: "each",
  fields: [
    { kind: "text", key: "password", label: "Mot de passe", default: "", secret: true, help: "Sans lui, personne ne peut rouvrir le fichier, pas même rohan. Envoyez-le par un autre canal que le fichier." },
    { kind: "text", key: "confirmation", label: "Répéter le mot de passe", default: "", secret: true },
  ],
  validate(_files, options) {
    const password = stringOption(options, "password");
    if (password.length < 12) return "Choisissez un mot de passe d'au moins 12 caractères : quelques mots au hasard conviennent.";
    if (password !== stringOption(options, "confirmation")) return "Les deux mots de passe sont différents.";
  },
  async run([file], options, { progress }) {
    progress(undefined, "Chiffrement");
    const { Encrypter } = await import("age-encryption");
    const encrypter = new Encrypter();
    encrypter.setPassphrase(stringOption(options, "password"));
    // As a stream: a large file does not have to fit in memory twice.
    const blob = await new Response(await encrypter.encrypt(file!.stream())).blob();
    return [{ name: `${file!.name}${EXTENSION}`, blob: new Blob([blob], { type: "application/octet-stream" }) }];
  },
};

export const fileDecrypt: FileOperation = {
  kind: "file",
  id: "file-decrypt",
  name: "Déchiffrer un fichier",
  description: "Rouvrir un fichier .age avec son mot de passe.",
  category: "archives",
  aliases: ["decrypt file", "open age file", "déchiffrement", "décrypter"],
  inputs: ["age"],
  outputs: ["*"],
  runtime: "worker",
  batch: "each",
  fields: [{ kind: "text", key: "password", label: "Mot de passe", default: "", secret: true }],
  validate(_files, options) {
    if (!stringOption(options, "password")) return "Saisissez le mot de passe du fichier.";
  },
  async run([file], options, { progress }) {
    progress(undefined, "Déchiffrement");
    const { Decrypter } = await import("age-encryption");
    const decrypter = new Decrypter();
    decrypter.addPassphrase(stringOption(options, "password"));
    let blob: Blob;
    try {
      blob = await new Response(await decrypter.decrypt(file!.stream())).blob();
    } catch {
      throw new OperationError("Mot de passe incorrect, ou fichier abîmé, ou chiffré avec une clé au lieu d'un mot de passe.");
    }
    return [{ name: file!.name.toLowerCase().endsWith(EXTENSION) ? file!.name.slice(0, -EXTENSION.length) : `${file!.name}.bin`, blob }];
  },
};
