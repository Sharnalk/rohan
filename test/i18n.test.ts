import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { catalogTexts, LOCALES, SOURCE_LOCALE } from "../src/i18n";
import { parseRoute, href } from "../src/web/router";

/** Every French text the website shows: t("…") and msg("…") in the code, user-facing errors, and the tool catalog. */
function translationKeys(): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(entry.name)) files.push(path);
    }
  };
  walk("src");
  const keys = new Set(catalogTexts());
  const patterns = [/\b(?:t|msg)\(\s*"((?:[^"\\]|\\.)*)"/g, /new OperationError\(\s*"((?:[^"\\]|\\.)*)"\s*\)/g];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const pattern of patterns) for (const match of source.matchAll(pattern)) keys.add(JSON.parse(`"${match[1]}"`) as string);
  }
  return [...keys];
}

/** Texts without a lowercase word ("PNG", "1920 × 1080", "16:9") read the same in every language. */
const needsTranslation = (key: string) => /\p{Ll}{2,}/u.test(key);
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe("translations", () => {
  const keys = translationKeys().filter(needsTranslation);
  // ROHAN_I18N_DUMP=<folder>: writes the missing keys of each language there, to translate them.
  const dump = process.env.ROHAN_I18N_DUMP;

  it.each(LOCALES.filter((locale) => locale !== SOURCE_LOCALE))("%s translates every text, with the same placeholders", (locale) => {
    let dictionary: Record<string, string> = {};
    try {
      dictionary = JSON.parse(readFileSync(`src/locales/${locale}.json`, "utf8")) as Record<string, string>;
    } catch {
      // No file yet: everything is missing.
    }
    const missing = keys.filter((key) => !(key in dictionary));
    if (dump) writeFileSync(join(dump, `missing-${locale}.json`), JSON.stringify(missing, null, 1));
    expect(missing).toEqual([]);
    for (const [key, value] of Object.entries(dictionary)) expect(placeholders(value), `${locale}: ${key}`).toEqual(placeholders(key));
  });

  it("gives every language its own addresses, French without a prefix", () => {
    expect(href({ page: "tool", id: "pdf-merge" }, "fr")).toBe("/fusionner-pdf");
    expect(href({ page: "tool", id: "pdf-merge" }, "en")).toBe("/en/pdf-merge");
    expect(href({ page: "overview" }, "de")).toBe("/de/");
    expect(href({ page: "category", category: "data" }, "es")).toBe("/es/category/data");
    expect(parseRoute("/en/pdf-merge")).toEqual({ page: "tool", id: "pdf-merge" });
    expect(parseRoute("/ar/settings")).toEqual({ page: "settings" });
    expect(parseRoute("/es/category/video")).toEqual({ page: "category", category: "video" });
    expect(parseRoute("/fusionner-pdf")).toEqual({ page: "tool", id: "pdf-merge" });
    expect(parseRoute("/en/")).toEqual({ page: "overview" });
  });
});
