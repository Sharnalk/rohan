import { cpSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { createServer, defineConfig, type Plugin } from "vite";
import { CATEGORY_SLUGS, toolSlug } from "./src/operations/slugs";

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
      // The tool list imports browser modules (`?url` assets…): Vite's own loader runs it, as it would in the page.
      const loader = await createServer({
        configFile: false,
        resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
        server: { middlewareMode: true, hmr: false, ws: false },
        appType: "custom",
        logLevel: "error",
      });
      const { CATEGORIES, OPERATIONS } = (await loader.ssrLoadModule("/src/operations/registry.ts")) as typeof import("./src/operations/registry");
      const { HOME_DESCRIPTION, HOME_TITLE, toolDescription, toolTitle } = (await loader.ssrLoadModule("/src/web/seo.ts")) as typeof import("./src/web/seo");
      await loader.close();

      const template = readFileSync(join(dir, "index.html"), "utf8");
      const write = (path: string, title: string, description: string) => {
        const url = `${SITE}${path}`;
        const head = [
          `<link rel="canonical" href="${url}" />`,
          `<meta property="og:title" content="${escapeHtml(title)}" />`,
          `<meta property="og:description" content="${escapeHtml(description)}" />`,
          `<meta property="og:url" content="${url}" />`,
          `<meta property="og:type" content="website" />`,
        ].join("\n    ");
        const html = template
          .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`)
          .replace(/<meta name="description" content="[^"]*"/, `<meta name="description" content="${escapeHtml(description)}"`)
          .replace("</head>", `    ${head}\n  </head>`);
        const file = join(dir, path, "index.html");
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, html);
        return url;
      };

      const urls = [write("/", HOME_TITLE, HOME_DESCRIPTION)];
      for (const operation of OPERATIONS) urls.push(write(`/${toolSlug(operation.id)}`, toolTitle(operation), toolDescription(operation)));
      for (const category of CATEGORIES) {
        urls.push(write(`/categorie/${CATEGORY_SLUGS[category.id]}`, `${category.name} · rohan`, category.description));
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

/** Copies the files that no page imports, but that are loaded by URL at runtime. */
function copyFiles(mode: string): Plugin {
  return {
    name: "copy-files",
    writeBundle({ dir = "" }) {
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

      // Tesseract.js (see src/pdf/ocr.ts): its worker script, its engine and the French and English models.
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
      for (const language of ["fra", "eng"]) {
        cpSync(
          `node_modules/@tesseract.js-data/${language}/4.0.0_best_int/${language}.traineddata.gz`,
          join(tesseract, `${language}.traineddata.gz`),
        );
      }
    },
  };
}
