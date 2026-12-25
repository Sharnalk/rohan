import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { createServer, defineConfig, type Plugin } from "vite";
import { LOCALES, RTL_LOCALES } from "./src/i18n-locales.ts";
import type { Route } from "./src/web/router";

/**
 * Two separate builds from the same sources:
 * - `vite build --mode extension` → dist/extension: the toolbar popup (plain DOM), with the files of extension/.
 * - `vite build --mode web`       → dist/web: the React workspace served by https://rohan.anas-dev.com,
 *   with the engines loaded by URL at runtime (OCR, FFmpeg).
 */
export default defineConfig(({ mode }) => ({
  base: "./",
  resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
  build: {
    outDir: `dist/${mode}`,
    rollupOptions: { input: mode === "extension" ? "popup.html" : "index.html" },
  },
  // Operation workers lazy-load their libraries: ES workers can be code-split.
  worker: { format: "es" },
  // @ffmpeg/ffmpeg creates its own worker from a relative URL: pre-bundling would break it.
  optimizeDeps: { exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util"] },
  // `pnpm preview:web` → the processing server of server/ when it runs locally.
  preview: { proxy: { "/api": "http://localhost:3000" } },
  plugins: mode === "extension" ? [copyFiles(mode)] : [react(), tailwindcss(), copyFiles(mode), pages()],
}));

/** Public address of the website, for canonical links and the sitemap. */
const SITE = (process.env.ROHAN_SITE_URL ?? "https://rohan.anas-dev.com").replace(/\/$/, "");

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * One HTML page per tool and per category (/fusionner-pdf/index.html…), each with its own title, description and
 * canonical link: search engines index them without running the app, which then starts as on any page.
 * Plus sitemap.xml and robots.txt.
 */
function pages(): Plugin {
  return {
    name: "pages",
    apply: "build",
    async writeBundle({ dir = "" }) {
      const template = readFileSync(join(dir, "index.html"), "utf8");
      const urls: string[] = [];
      for (const target of LOCALES) {
        // The tool list imports browser modules (`?url` assets…): Vite's own loader runs it, as it would in the page.
        // A fresh loader per language: the catalog is translated in place (src/i18n.ts).
        const loader = await createServer({
          configFile: false,
          resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
          server: { middlewareMode: true, hmr: false, ws: false },
          appType: "custom",
          logLevel: "error",
        });
        const { startLocale } = (await loader.ssrLoadModule("/src/i18n.ts")) as typeof import("./src/i18n");
        await startLocale(target);
        const { CATEGORIES, OPERATIONS } = (await loader.ssrLoadModule("/src/operations/registry.ts")) as typeof import("./src/operations/registry");
        const seo = (await loader.ssrLoadModule("/src/web/seo.ts")) as typeof import("./src/web/seo");
        const { href } = (await loader.ssrLoadModule("/src/web/router.ts")) as typeof import("./src/web/router");
        await loader.close();

        const write = (route: Route, title: string, description: string) => {
          const path = href(route, target);
          const url = `${SITE}${path}`;
          const head = [
            `<link rel="canonical" href="${url}" />`,
            // The same page in every language, for search engines; the French one is the default.
            ...LOCALES.map((other) => `<link rel="alternate" hreflang="${other}" href="${SITE}${href(route, other)}" />`),
            `<link rel="alternate" hreflang="x-default" href="${SITE}${href(route, "fr")}" />`,
            `<meta property="og:title" content="${escapeHtml(title)}" />`,
            `<meta property="og:description" content="${escapeHtml(description)}" />`,
            `<meta property="og:url" content="${url}" />`,
            `<meta property="og:type" content="website" />`,
          ].join("\n    ");
          const html = template
            .replace(/<html lang="[^"]*">/, `<html lang="${target}" dir="${RTL_LOCALES.includes(target) ? "rtl" : "ltr"}">`)
            .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`)
            .replace(/<meta name="description" content="[^"]*"/, `<meta name="description" content="${escapeHtml(description)}"`)
            .replace("</head>", `    ${head}\n  </head>`);
          const file = join(dir, path, "index.html");
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(file, html);
          urls.push(url);
        };

        write({ page: "overview" }, seo.homeTitle(), seo.homeDescription());
        for (const operation of OPERATIONS) write({ page: "tool", id: operation.id }, seo.toolTitle(operation), seo.toolDescription(operation));
        write({ page: "guide" }, seo.routeTitle({ page: "guide" }), seo.guideDescription());
        for (const category of CATEGORIES) write({ page: "category", category: category.id }, `${category.name} · rohan`, category.description);
      }
      writeFileSync(
        join(dir, "sitemap.xml"),
        [
          `<?xml version="1.0" encoding="UTF-8"?>`,
          `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
          ...urls.map((url) => `  <url><loc>${url}</loc></url>`),
          `</urlset>`,
          ``,
        ].join("\n"),
      );
      writeFileSync(join(dir, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
    },
  };
}

/**
 * IS-Net, which finds the subject of a photo (src/operations/images/background.ts). Apache-2.0, from
 * https://github.com/xuebinqin/DIS, compressed to 44 MB. No npm package has it, and it is too big for the repository.
 */
const BACKGROUND_MODEL = {
  url: "https://huggingface.co/SacredNoir/isnet-general-use-onnx/resolve/main/isnet-general-use-q8.onnx",
  sha256: "feed6f32a5e707ca7e939576b2d891b23fb9eb4114749657a5efc64e8651e43a",
  file: "isnet-general-use-q8.onnx",
};

/** Downloads the model once, kept for the next builds. Never fails the build: only this tool needs it. */
async function copyBackgroundModel(dir: string): Promise<void> {
  const { url, sha256, file } = BACKGROUND_MODEL;
  const cached = join("node_modules/.cache/rohan", file);
  try {
    if (!existsSync(cached)) {
      const download = async () => {
        const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return new Uint8Array(await response.arrayBuffer());
      };
      // Three tries, 5 seconds apart: a cut connection must not cost the tool until the next deployment.
      const retry = () => new Promise((resolve) => setTimeout(resolve, 5000)).then(download);
      const bytes = await download().catch(retry).catch(retry);
      // Exactly the file that was tested, whatever happens on the other side.
      const found = createHash("sha256").update(bytes).digest("hex");
      if (found !== sha256) throw new Error(`unexpected content (sha256 ${found})`);
      mkdirSync(dirname(cached), { recursive: true });
      writeFileSync(cached, bytes);
    }
    cpSync(cached, join(dir, "models", file));
  } catch (error) {
    console.warn(`\nWARNING: background removal will not work on this build, its model could not be downloaded:`, error, "\n");
  }
}

/** Copies the files that no page imports, but that are loaded by URL at runtime. */
function copyFiles(mode: string): Plugin {
  return {
    name: "copy-files",
    async writeBundle({ dir = "" }) {
      if (mode === "extension") {
        // Manifest, background script and icons.
        cpSync("extension", dir, { recursive: true });
        return;
      }

      // pdf.js decoders for JBIG2 and JPEG 2000 images, common in scans: needed to draw the pages for the OCR.
      cpSync("node_modules/pdfjs-dist/wasm", join(dir, "pdfjs-wasm"), { recursive: true });

      // FFmpeg compiled to WebAssembly (see src/operations/media/ffmpeg.ts): single-threaded build,
      // so the site needs no cross-origin isolation headers. About 32 MB, downloaded on the first media job.
      cpSync("node_modules/@ffmpeg/core/dist/esm", join(dir, "ffmpeg"), { recursive: true });

      // Tesseract.js (see src/pdf/ocr.ts): its worker script, its engine and its models, one per language (src/operations/ocr-language.ts).
      const tesseract = join(dir, "tesseract");
      cpSync("node_modules/tesseract.js/dist/worker.min.js", join(tesseract, "worker.min.js"));
      // The engine comes in several builds; Tesseract.js picks the fastest one the browser supports.
      // Only the "lstm" builds are copied: the OCR uses the LSTM engine only.
      // tesseract.js-core is a dependency of tesseract.js, so it is found from there (pnpm does not hoist it).
      const core = dirname(createRequire(import.meta.url).resolve("tesseract.js-core", {
        paths: [realpathSync("node_modules/tesseract.js")],
      }));
      for (const file of readdirSync(core).filter((name) => name.endsWith("lstm.wasm.js"))) {
        cpSync(join(core, file), join(tesseract, file));
      }
      for (const language of ["fra", "eng", "spa", "deu"]) {
        cpSync(
          `node_modules/@tesseract.js-data/${language}/4.0.0_best_int/${language}.traineddata.gz`,
          join(tesseract, `${language}.traineddata.gz`),
        );
      }

      await copyBackgroundModel(dir);
    },
  };
}
