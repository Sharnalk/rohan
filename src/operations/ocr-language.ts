import { type Field, type Options, stringOption } from "./types";

const DEFAULT_LANGUAGES = "fra+eng";

/** The language of the text to recognise. Fewer languages at once = faster and fewer mistakes, so English comes with one other. */
export const ocrLanguageField: Field = {
  kind: "select",
  key: "language",
  label: "Langue du texte",
  default: DEFAULT_LANGUAGES,
  choices: [
    { value: DEFAULT_LANGUAGES, label: "Français et anglais" },
    { value: "spa+eng", label: "Espagnol et anglais" },
    { value: "deu+eng", label: "Allemand et anglais" },
  ],
};

/** Names of the Tesseract models. Workflows saved before this setting existed have none. */
export const ocrLanguages = (options: Options): string[] => (stringOption(options, "language") || DEFAULT_LANGUAGES).split("+");
