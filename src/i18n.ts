import { type Locale, LOCALES, SOURCE_LOCALE } from "./i18n-locales";
import { CATEGORIES, OPERATIONS } from "./operations/registry";

/**
 * Languages of the website. French is the source: every text is written in French in the code, and is its own
 * translation key (`t("Lancer")`). The other languages map those French texts in src/locales/<locale>.json;
 * test/i18n.test.ts checks that none is missing.
 *
 * The language comes from the address: /en/merge-pdf, /es/…; French pages have no prefix (/fusionner-pdf), so the
 * addresses already indexed stay. The home page "/" sends a visitor to the language of their browser, or to the
 * one they chose before. Switching language reloads the page: texts are set once, at start.
 */
export { LOCALE_NAMES, LOCALES, type Locale, RTL_LOCALES, SOURCE_LOCALE } from "./i18n-locales";
/** For browsers in a language the website does not speak. */
const FALLBACK_LOCALE: Locale = "en";

const SAVED_KEY = "rohan-locale";

const isLocale = (value: string | null | undefined): value is Locale => LOCALES.includes(value as Locale);

/** "/en/merge-pdf" → { locale: "en", rest: "/merge-pdf" }; "/fusionner-pdf" → French. */
export function splitLocale(path: string): { locale: Locale; rest: string } {
  const first = /^\/([a-z]{2})(?=\/|$)/.exec(path)?.[1];
  if (isLocale(first) && first !== SOURCE_LOCALE) return { locale: first, rest: path.slice(3) || "/" };
  return { locale: SOURCE_LOCALE, rest: path };
}

/** The saved choice, else the first browser language the website speaks, else English. */
export function preferredLocale(): Locale {
  try {
    const saved = localStorage.getItem(SAVED_KEY);
    if (isLocale(saved)) return saved;
  } catch {
    // Storage unavailable: use the browser languages.
  }
  for (const language of navigator.languages ?? [navigator.language]) {
    const code = language.slice(0, 2).toLowerCase();
    if (isLocale(code)) return code;
  }
  return FALLBACK_LOCALE;
}

export function saveLocale(locale: Locale): void {
  try {
    localStorage.setItem(SAVED_KEY, locale);
  } catch {
    // Storage unavailable: the choice lasts as long as the address.
  }
}

let current: Locale = SOURCE_LOCALE;
let messages: Record<string, string> = {};

export const locale = (): Locale => current;
/** "" in French, "/en" in English: put before every address of the website. */
export const localePrefix = (target: Locale = current): string => (target === SOURCE_LOCALE ? "" : `/${target}`);

/**
 * The text in the current language. `vars` fill {name} placeholders: t("{count} outils", { count: 3 }).
 * A text without a translation stays in French.
 */
export function t(text: string, vars?: Record<string, string | number>): string {
  const translated = messages[text] ?? text;
  return vars ? translated.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match)) : translated;
}

/** Marks a text translated later, where it is shown with t(): lets test/i18n.test.ts find it. */
export const msg = (text: string): string => text;

const LOADERS = import.meta.glob<{ default: Record<string, string> }>("./locales/*.json");

/** Loads a language and translates the tools and categories in place. Call once, before the first render. */
export async function startLocale(target: Locale): Promise<void> {
  current = target;
  if (target === SOURCE_LOCALE) return;
  const load = LOADERS[`./locales/${target}.json`];
  // A language without its file stays in French rather than showing a blank page (test/i18n.test.ts catches it).
  if (!load) return;
  messages = (await load()).default;
  localizeCatalog(messages);
}

/** Every text of the tools (names, descriptions, settings) and categories, replaced by its translation. */
export function localizeCatalog(dictionary: Record<string, string>): void {
  const tr = (text: string) => dictionary[text] ?? text;
  for (const category of CATEGORIES) {
    category.name = tr(category.name);
    category.description = tr(category.description);
  }
  for (const operation of OPERATIONS) {
    operation.name = tr(operation.name);
    operation.description = tr(operation.description);
    if (operation.kind === "text") {
      operation.inputLabel = tr(operation.inputLabel);
      if (operation.secondInputLabel) operation.secondInputLabel = tr(operation.secondInputLabel);
    }
    for (const field of operation.fields) {
      field.label = tr(field.label);
      if (field.help) field.help = tr(field.help);
      if (field.kind === "text" && field.placeholder) field.placeholder = tr(field.placeholder);
      if (field.kind === "select") for (const choice of field.choices) choice.label = tr(choice.label);
    }
  }
}

/** Every French text of the catalog: the keys each language file must translate (see test/i18n.test.ts). */
export function catalogTexts(): string[] {
  const texts = CATEGORIES.flatMap((category) => [category.name, category.description]);
  for (const operation of OPERATIONS) {
    texts.push(operation.name, operation.description);
    if (operation.kind === "text") texts.push(operation.inputLabel, ...(operation.secondInputLabel ? [operation.secondInputLabel] : []));
    for (const field of operation.fields) {
      texts.push(field.label, ...(field.help ? [field.help] : []));
      if (field.kind === "text" && field.placeholder) texts.push(field.placeholder);
      if (field.kind === "select") texts.push(...field.choices.map((choice) => choice.label));
    }
  }
  return [...new Set(texts)];
}
