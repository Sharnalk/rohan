/** The languages of the website, without any dependency: the build config (vite.config.ts) reads them too. */
export const LOCALES = ["fr", "en", "es", "de", "ar"] as const;
export type Locale = (typeof LOCALES)[number];
export const SOURCE_LOCALE: Locale = "fr";
export const LOCALE_NAMES: Record<Locale, string> = { fr: "Français", en: "English", es: "Español", de: "Deutsch", ar: "العربية" };
export const RTL_LOCALES: readonly Locale[] = ["ar"];
