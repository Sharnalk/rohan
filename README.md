# rohan

**Everything in. Anything out.** Free file tools that run in your browser: PDF, video, images, audio, data, archives.
No account, no upload, no watermark. https://rohan.anas-dev.com

## Tools

| Category | Tools |
| --- | --- |
| Documents | PDF to text / Markdown / HTML (with OCR for scans), images to PDF, merge, split, organize pages (reorder, delete, extract, rotate), add text, image or drawn signature, **digital signature (PAdES), with or without a certificate**, signature check, **text editing with the PDF's own font**, form filling, redaction, searchable scans (OCR), photo to clean scan, metadata, compress\*, protect\*, unlock\*, office conversion\* (DOCX, ODT, PPTX, XLSX, Works, WordPerfect, Publisher, Visio → PDF, DOCX, ODT, EPUB), old Office files to DOCX / XLSX / PPTX\* |
| Video | convert (MP4, WebM, MKV, MOV, AVI, WMV, MPEG-2, 3GP, FLV, TS, OGV; also reads VOB, MTS, RealMedia, MXF, DV), compress, trim, merge, resize / aspect ratio, extract audio, extract frames, GIF, subtitles, blur an area, media information |
| Images | convert (PNG, JPEG, WebP, AVIF, TIFF, GIF, BMP, TGA, PCX, PPM; also reads HEIC, SVG, PSD, JPEG 2000, DDS, QOI, SGI), compress, resize, rotate / flip, remove EXIF (lossless), inspect EXIF, crop, brightness / contrast / black and white, watermark, **background removal**, image to text (OCR in French, English, Spanish and German), blur an area, QR codes (create, read), favicons |
| Audio | convert / bitrate (MP3, M4A, OGG, Opus, FLAC, WAV, AIFF, WMA, AC-3, MP2, AU; also reads AMR, CAF, VOC, APE, WavPack, DTS), trim (with waveform), merge, normalize loudness |
| Developer tools | JSON, YAML, TOML, XML, SQL formatters, CSV to JSON / Excel, Base64, URL encoding, JWT decoder, hashes, diff, Markdown ↔ HTML, contacts and calendars (VCF, ICS) to CSV |
| Network & system | IP subnet calculator, network captures (PCAP, PCAPNG) and HAR to CSV, TLS certificate reader, URL parser, timestamps (Unix, FILETIME, .NET), number bases, chmod, INI / .env ↔ JSON, text encodings (DOS, Windows, Mac → UTF-8), hex viewer |
| Archives & files | ZIP / TAR / TAR.GZ create and extract, 7Z / RAR / ISO / CAB / LZH / TAR.XZ to ZIP\*, GZIP, password encryption ([age](https://age-encryption.org) format), checksums, real file type, file comparison, batch rename |

\* runs on the optional rohan server (see below): the only tools that upload a file, after the user agrees.
Signature levels B-T and B-LT also need the server, as a relay to timestamp and revocation services (no file is sent).

Drop files on the overview to see only the tools that fit them (files of several formats also get the tools that take them
all: 2 JPG + 1 PNG → Images to PDF), browse by format (`/formats`), or search any tool with **Ctrl K** (“compresser pdf”, “mp4 en webm”).

The search on the home page also understands conversions in every language (“pdf en png”, “pdf to jpg”, “pdf zu png”)
and opens the tool with the output format already chosen. The theme follows the system unless you pick one.

The website speaks French, English, Spanish, German and Arabic (`src/locales/*.json`, the French text is the key; the
`/` page picks the visitor's language). French addresses have no prefix (`/fusionner-pdf`, see `src/operations/slugs.ts`),
the others do and use the tool id (`/en/pdf-merge`, `/ar/pdf-merge`); the build writes a page per tool and per category in
every language with its title, description and `hreflang` links, plus `sitemap.xml` and `robots.txt` for search engines (`ROHAN_SITE_URL`, default https://rohan.anas-dev.com). Old `#/…`
links are redirected.

**Workflows** chain tools: each step takes the files the previous one made (resize → images to PDF → split). They are
saved in the browser and run again on other files; dropped files that fit a workflow's first step offer it.
Most tools take a batch of files: one job per file, results downloadable one by one or as a ZIP.

The browser extension keeps its own job: on a PDF tab, copy or download its text or Markdown.

## Privacy

- Tools run in the browser (pdf.js, pdf-lib, FFmpeg compiled to WebAssembly, Tesseract, IS-Net, canvas, Web Crypto). The engines are
  served by the website itself: no third-party request.
- Audience (optional, off in a build from this repository): when the build sets `VITE_UMAMI_SRC` and `VITE_UMAMI_ID`
  (with Docker Compose: `UMAMI_SCRIPT_URL` and `UMAMI_WEBSITE_ID`), the website counts page views and tool runs (tool id,
  number of files) with its owner's Umami server. No cookie, never a file name or content, nothing under Do Not Track, and
  an opt-out in Settings.
- The server tools say so on their page and run only once the user allows it (Settings, off by default).
  The server keeps the file in a temporary folder deleted right after the job, and logs nothing about it.
- Signatures: “Add text, image or signature” draws a picture, with no legal value on its own. “Sign a PDF” makes a
  PAdES signature, either with the user's own `.p12` / `.pfx` or with a self-signed certificate made in the browser (it shows
  any later change, but no authority vouches for the name: Acrobat reports an unknown identity), at level B-B, B-T (timestamp from Sectigo or DigiCert) or B-LT
  (+ certificates and OCSP / CRL answers, to check it offline for years). The private key never leaves the page; for B-T and
  B-LT, the rohan server relays hashes and public certificate data to those services, never the document. The legal level
  depends on the certificate (eIDAS qualified = qualified certificate on a qualified device), not on rohan.

| Extension permission | Why |
| --- | --- |
| `activeTab` | Read the URL of the current tab, to know whether it shows a PDF. |
| Access to websites (optional) | Download the PDF shown in the tab to convert it, and recognise PDF tabs to animate the icon. Asked on the first PDF, never at install. |

## Build from source

Requirements: Node.js 22 or later (24 for the server), pnpm 12.8.1 (`corepack enable` installs the right version).

```bash
pnpm install --frozen-lockfile
pnpm build          # both builds
pnpm test           # unit tests (vitest)
pnpm typecheck
```

- `pnpm build:extension` → `dist/extension/`: the popup, background script, manifest, icons.
- `pnpm build:web` → `dist/web/`: the website, with the OCR and FFmpeg engines. `pnpm preview:web` serves it on :4173
  (and forwards `/api` to a server on :3000).
  The first build downloads the background removal model (44 MB, checked against its SHA-256) from Hugging Face; without it,
  the build goes on and only that tool is unavailable.
- `pnpm dev` rebuilds the extension on every change.

To try the extension: `chrome://extensions` → Developer mode → *Load unpacked* → `dist/extension/`, or in Firefox
`about:debugging#/runtime/this-firefox` → *Load Temporary Add-on* → `dist/extension/manifest.json`.

## Self-hosting

Website only (every tool but the server ones):

```bash
docker build -t rohan . && docker run -p 8080:80 rohan
```

Website and processing server (Ghostscript, qpdf, LibreOffice, bsdtar):

```bash
docker compose up --build    # http://localhost:8080 (ROHAN_PORT to change it)
```

The port is bound to `127.0.0.1` only. On a server, put a reverse proxy in front: with Dokploy, create a *Docker Compose*
app from this repository and give the service `web` a domain on port 80. nginx reads the visitor's address from
`X-Forwarded-For` when the request comes from a private network (the proxy) and limits each visitor to 60 relay requests
and 10 server jobs a minute (answer 429).

The server runs with Node and no npm dependency (`node server/src/main.ts`). Settings by environment:
`ROHAN_MAX_MB` (200), `ROHAN_TIMEOUT_S` (120), `ROHAN_MAX_JOBS` (2, more wait in a queue of 20), `ROHAN_TEMP`, `PORT`.
`GET /api/health` reports the installed engines, the queue and job counts; each job logs one JSON line (operation, size, time, status).
`docker-compose.yml` caps memory, CPU and processes, and mounts the temporary folder in RAM.

## Project structure

```
src/core/         PDF text items → lines → blocks → text / Markdown / HTML
src/pdf/          pdf.js reading, OCR (Tesseract), page rendering for previews
src/files/        file type detection from content, chunked reading
src/operations/   every tool: types.ts (the contract), registry.ts (the list), search.ts, one folder per category
src/jobs/         job queue (batches, progress, cancellation) and the Web Worker that runs operations
src/server/       client of the processing server
src/web/          React workspace (shadcn/ui): views, visual editors, components
src/ui/           extension popup (plain DOM)
server/           processing server (Node, no framework) and its Dockerfile
docs/             architecture decisions
```

See [docs/architecture.md](docs/architecture.md).

## License

[MIT](LICENSE)
