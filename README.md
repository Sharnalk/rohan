# rohan

Convert PDFs into Markdown (`.md`) or plain text (`.txt`), with a browser extension and a website:
https://rohan.anas-dev.com. Everything runs in your browser: the PDF is never sent anywhere.

## Features

- **Extension, on a PDF tab**: click the toolbar button to copy or download the PDF you are reading,
  as text or Markdown. If the PDF has no usable text (a scan…), the popup says so and points to the website.
  When a web PDF finishes loading, the black hat of the icon tips and turns into Heaven's Door's hat
  (once access to websites is given).
- **Website**: drop one or several PDFs, preview each result, then copy or download them one by one,
  or select several to copy them together. **Try OCR** reads the PDFs without usable text from the picture
  of their pages (text recognition with [Tesseract.js](https://github.com/naptha/tesseract.js), French and English).
- Markdown output detects headings (from font sizes), paragraphs and lists.
- Light and dark themes.

## Privacy

rohan collects no data. The website and the extension convert the PDFs in your browser; the OCR too.

| Extension permission | Why |
| --- | --- |
| `activeTab` | Read the URL of the current tab, to know whether it shows a PDF. |
| Access to websites (optional) | Download the PDF shown in the tab to convert it, and recognise PDF tabs to animate the icon. Asked on the first PDF, never at install. |

## Install

- Chrome Web Store: _coming soon_
- Firefox Add-ons: _coming soon_

## Build from source

Requirements: Node.js 22 or later, pnpm 12.8.1 (`corepack enable` installs the right version).

```bash
pnpm install --frozen-lockfile
pnpm build
```

- `pnpm build:extension` → `dist/extension/`: the extension (popup, background script, manifest, icons).
- `pnpm build:web` → `dist/web/`: the website, with the OCR files. `pnpm preview:web` serves it locally.
- `pnpm build` does both. Type checking: `pnpm typecheck`.

To try the extension without installing it from a store:

- **Chrome**: `chrome://extensions` → Developer mode → *Load unpacked* → select `dist/extension/`.
- **Firefox**: `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on* → select `dist/extension/manifest.json`.

`pnpm dev` rebuilds the extension on every change; reload it to see the change.

### Local PDFs (`file://`)

- **Chrome**: enable *Allow access to file URLs* in the extension details.
- **Firefox**: extensions cannot read local files. Drop the file on the website.

## Website

```bash
docker build -t rohan .
docker run -p 8080:80 rohan
```

Then open http://localhost:8080.

## Project structure

```
src/pdf/     PDF reading (pdf.js) → text items; OCR (Tesseract.js) for PDFs without text
src/core/    items → lines → blocks → text / Markdown
src/ui/      website page (converter) and extension popup
extension/   manifest, background script and icons, copied into the extension
public/      scripts copied as is into both builds
```

## License

[MIT](LICENSE)
