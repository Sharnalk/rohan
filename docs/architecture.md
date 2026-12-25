# Architecture

## One contract for every tool

`src/operations/types.ts` defines what a tool is. An operation is plain logic, with no React:

- `id`, `name`, `description`, `category`, `aliases` (for the search);
- `inputs` / `outputs` as canonical extensions (`"*"` = any file);
- `fields`: its settings (select, number, text, boolean, file), from which the UI builds the form;
- `runtime`: `worker`, `main` or `server` (below);
- `batch`: `each` (one job per file) or `all` (one job for all files, in list order: merge);
- `validate` and `run(files, options, { signal, progress })`.

Text tools (formatters, encoders) are `TextOperation`s: text in, text out, run as the user types.

Adding a tool = one module + one line in `registry.ts`. Modules import their heavy libraries (`pdf-lib`, FFmpeg,
`node-forge`…) inside `run`, so the registry is cheap to load and each library becomes its own chunk.

## Where operations run

| Runtime | Used for | Cancel |
| --- | --- | --- |
| `worker` | pdf-lib, signatures, archives, checksums: pure computation | the worker is terminated |
| `main` | engines that need the DOM or bring their own worker: pdf.js + Tesseract, FFmpeg.wasm, canvas | `AbortSignal`, FFmpeg terminated |
| `server` | Ghostscript, qpdf, LibreOffice, bsdtar | the request is aborted, the server kills the process |

The choice is made per operation, by its author, from what the browser can do. A file never goes to the server when the
browser can do the job. Server tools are visibly marked, and the queue refuses to run them without the user's consent
(`src/settings.ts`).

## Job queue

`src/jobs/queue.ts` is the only place that runs operations. States: `queued → processing → completed | failed | cancelled`;
before a job exists, the tool page shows `idle → validating → ready | invalid` (`checkJob`: file count, real format from the
content, required options, the operation's own check). At most 2 jobs run at once, and only one `main` job (FFmpeg and OCR
are heavy). Progress events are throttled. User-facing errors are `OperationError`s; anything else is logged and shown as
“Unexpected error”.

## Workflows

`src/jobs/workflow.ts`: a workflow is a list of steps (tool id + options), saved in localStorage (`src/web/workflows.ts`).
`runWorkflow` feeds each step with the previous results, keeps each step's batching (`each` = one run per file, `all` = one
run for all) and checks every run like a job (`checkJob`), so an error names its step. The whole chain is wrapped as one
`FileOperation` and goes through the job queue like any tool: progress, cancel, results. Each step still runs in its own
runtime (worker, page, server with consent).

Shortcuts: steps run one after the other; tools set by hand on the file itself (`needsEditor`) and tools with a required file setting (certificate, subtitles) are not offered,
since a file cannot be saved in the template; the editor only offers steps whose inputs match the previous step's possible
outputs, the real format is checked when it runs.

## Large files

- Detection reads the first 512 bytes only.
- FFmpeg mounts the input files (WORKERFS) instead of copying them into its memory.
- Checksums, ZIP creation and extraction, gzip read files chunk by chunk; TAR entries are slices of the Blob.
- Known limits, marked `shortcut:` in the code: results are held in memory until the tab is closed; FFmpeg uses its
  single-threaded build (no COOP/COEP headers needed, slower); waveforms and PDF thumbnails are skipped past a size.

## Security

- Archives: entry paths are normalised, `..` and absolute paths are skipped, extraction stops past 10 000 entries,
  2 GB, or 1000× the archive size (zip bombs).
- `archive-to-zip` copies entries from archive to archive (`bsdtar @file`): nothing is extracted to the disk, and `prlimit`
  stops the output at 512 MB.
- Server: one temporary folder per job, deleted after the response (and swept every 10 min); size, time, concurrency and
  queue limits; commands spawned without a shell from whitelisted options; passwords passed to qpdf in a 0600 argument
  file, never on the command line; options in a header, never in the URL (access logs); errors never show paths; logs
  contain no file name.
- Rate limits (nginx, per visitor): 60 requests a minute to the PKI relay (burst 40: a B-LT signature makes about ten),
  10 server jobs a minute (burst 5). `X-Forwarded-For` is trusted only from private networks, i.e. the reverse proxy.
- Docker: the website port is bound to localhost (the reverse proxy reaches it through Docker's network), the server has
  no port at all and a name unlikely to clash on Dokploy's shared network (`rohan-server`); non-root user, read-only root filesystem, temporary folder in RAM, memory / CPU / process limits.

## Signatures

`src/operations/documents/pades.ts` signs with PAdES (ETSI EN 319 142-1): `/SubFilter ETSI.CAdES.detached`, SHA-256,
signed attributes content-type, message-digest and signing-certificate-v2, no signing-time (PAdES puts it in `/M`).
RSA and ECDSA (P-256/384/521) keys; `.p12` files from Windows (3DES) and OpenSSL 3 (AES) are read by node-forge, then the key
is imported into Web Crypto as non-extractable.

Without a `.p12`, `createIdentity` makes a P-256 key and a self-signed certificate for that one signature. The signature is
as strong against changes, but the name is only a claim. A recognised identity needs a certificate from an authority of the
Adobe (AATL) or European (EUTL) trust lists: no code can replace it.

| Level | What is added | Network |
| --- | --- | --- |
| B-B | the signature | none |
| B-T | an RFC 3161 timestamp of the signature value, as the unsigned attribute signature-time-stamp (`timestamp.ts`) | the TSA receives a SHA-256 hash |
| B-LT | a `/DSS` appended as an incremental update (`dss.ts`): every certificate up to the root, an OCSP answer for each (CRL when there is no OCSP), for the signer's chain and the TSA's (`validation-data.ts`) | CA issuers, OCSP, CRL |

Timestamp authorities, OCSP responders and CRL servers send no CORS headers: the browser reaches them through
`POST /api/pki` on the rohan server (`server/src/pki-proxy.ts`). Only hashes and public certificate data go through, never
the document. The relay accepts public addresses only (checked in the DNS lookup used for the connection, so no DNS
rebinding gap), ports 80, 443 or above 1023, two request types, 12 MB answers, 15 s, one IPv4 retry on a reset.

Choices worth knowing:

- TSAs offered: Sectigo (default) and DigiCert, free and without account. Neither is an eIDAS *qualified* timestamp
  service; qualified ones need a contract. FreeTSA was tried and dropped: its OCSP responder certificate has an encoding
  that strict validators reject.
- A CA certificate whose issuer is not published (a cross-certified root, like Sectigo's “Root R46” signed by USERTrust)
  ends the chain; its OCSP status is still fetched, from the hashes of its issuer name and key, so validators that trust the
  upper root find it.
- B-LT fails, with the name of the certificate, when a chain is incomplete or no revocation answer can be found:
  a file is never labelled long-term without the data.
- Signing a PDF that is already signed needs an incremental signature (pdf-lib rewrites the file): refused for now.

Checks: unit tests build an offline PKI (root, signer, TSA, CRL) and verify B-T and B-LT; live runs against Sectigo and
DigiCert were validated with pyHanko (`ades_lta_validation`, offline, revocation from the DSS only): Sectigo B-LT gives
`AdESPassed.OK` with the system trust store. DigiCert B-LT passes when DigiCert Assured ID Root CA is the anchor; with the
self-signed “Trusted Root G4” as anchor, pyHanko mismatches it with the cross-signed G4 of the chain (a pyHanko limitation
with cross-certificates).

Not done:

- **B-LTA**: a document timestamp after the DSS, renewed before the TSA certificate expires.
- **Smart cards and USB tokens**: a web page cannot reach them; it needs a native component (see the README).

Checking a signature (`verify-signature.ts`) tells whether the signed bytes are intact, whether something was added after
them, and who the certificate names. It does not check trust lists nor revocation, and says so in its report.

## Editing the text of a PDF

`src/pdf/edit-text.ts` changes only the text operators of the page's content stream (`content-stream.ts` finds them); all the
rest of the page is copied as is. The new text is written with the font already in the file:

- a PDF usually embeds only the letters it uses. Letters already on the page reuse the same codes, with their kerning;
- for other letters, the user gives the complete font (installed font through the browser, or a `.ttf` / `.otf`). Its
  PostScript name must be the one in the PDF. Without it, the edit is refused: rohan never swaps in a lookalike.

Not supported: text inside Form XObjects, Type 3 and vertical fonts, `.ttc` collections, moving the text to the next line.
Editing is not redaction, and a signed PDF is refused.

## Removing the background of an image

`background.ts` runs IS-Net (Apache-2.0, compressed to 44 MB) with onnxruntime-web, in a worker of its own. Compared on the same
photos: u2netp (5 MB) loses arms, ormbg (44 MB) only knows people, the well-known IMG.LY package is AGPL. The model is in no npm
package: the web build downloads it once, checks its SHA-256 and copies it to `models/`, so visitors still get it from the
website. Limit: a photo without a clear subject comes out speckled.

## Redaction

`pdf-redact.ts` draws every page as an image (200 dpi) with the black areas painted in, and builds a new PDF from these
images: no text, metadata, attachment or hidden layer of the original can remain. The price is a larger file without text;
the OCR tool can make it searchable again. The search (`find-text.ts`) only proposes areas: the user sees and removes them.

## UI

React 19 + Tailwind 4 + shadcn/ui (radix), only for the website; the extension popup stays plain DOM. Real addresses
(`/fusionner-pdf`, `/en/pdf-merge`, `src/web/router.ts`): links change the page without a reload, nginx answers `index.html` for unknown
paths, and the build writes one HTML page per tool and per category in each language (title, description, canonical and
`hreflang` links) for search engines. Texts go through `t()` (`src/i18n.ts`) with the French text as key; the tool catalog
is translated in place before the first render, and changing language reloads the page. `test/i18n.test.ts` fails when a
text has no translation (`ROHAN_I18N_DUMP=<dir>` writes the missing keys). Tools with special needs get a visual editor
(`src/web/editors`: page thumbnails, stamp placement and signature pad, trim with waveform, metadata pre-fill, PDF text, form fields, areas to hide, corners of a sheet) that only edits
options. pdf.js is the legacy build: the modern one needs `Uint8Array.toHex` (Chrome 140+, Safari 18.2+).
