import "./styles.css";
import { convertPages, type Conversion } from "../core/convert-pages";
import { extractItems, UnreadablePdfError } from "../pdf/pdfjs-extract-items";
import { getElement } from "./dom";
import { download } from "./download";
import { EXTENSIONS, FORMATS } from "./format-switch";

/** Optional in the manifest: asked once, the first time the popup opens on a PDF. */
const ALL_SITES = { origins: ["<all_urls>"] };

/** The converter page, with OCR, lives on the website: the extension only has this popup. */
const SITE_URL = "https://rohan.anas-dev.com/";

const content = getElement("content");
const fileName = getElement("file-name");
const permission = getElement("permission");
const allowButton = getElement<HTMLButtonElement>("allow-button");
const ocrHint = getElement("ocr-hint");
const statusElement = getElement("status");
const statusText = getElement("status-text");
const actions = getElement<HTMLFieldSetElement>("actions");

let conversion: Conversion = { text: "", markdown: "", html: "" };
let baseName = "";

function setStatus(state: "loading" | "done" | "error", message: string): void {
  statusElement.dataset.state = state;
  statusText.textContent = message;
}

async function openSite(): Promise<void> {
  await chrome.tabs.create({ url: SITE_URL });
  window.close();
}

/** Last segment of the path, decoded when possible: "My%20file.pdf" → "My file.pdf". */
function lastSegment(url: URL): string {
  const segment = url.pathname.split("/").at(-1) ?? "";
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Downloads the PDF of the tab again (with the site cookies, for PDFs behind a login) and converts it. */
async function convert(url: string): Promise<void> {
  setStatus("loading", "Converting…");
  try {
    const response = await fetch(url, { credentials: "include" });
    if (!response.ok) throw new Error(`could not download the PDF (HTTP ${response.status}).`);
    const pages = await extractItems(await response.arrayBuffer());
    conversion = convertPages(pages);
    actions.disabled = false;
    setStatus("done", `Ready to copy · ${pages.length} page${pages.length === 1 ? "" : "s"}.`);
  } catch (error) {
    setStatus("error", `This PDF cannot be copied: ${error instanceof Error ? error.message : String(error)}`);
    // No usable text (scan…): only the OCR of the website can read it.
    ocrHint.hidden = !(error instanceof UnreadablePdfError && error.needsOcr);
  }
}

async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    setStatus("done", "Copied to the clipboard.");
  } catch {
    setStatus("error", "Failed: could not copy to the clipboard.");
  }
}

for (const format of FORMATS) {
  getElement(`copy-${format}`).addEventListener("click", () => copy(conversion[format]));
  getElement(`download-${format}`).addEventListener("click", () => {
    download(conversion[format], `${baseName}.${EXTENSIONS[format]}`);
  });
}
getElement("open-site").addEventListener("click", openSite);
getElement("ocr-button").addEventListener("click", openSite);

// activeTab gives the URL of the tab the popup was opened on.
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const url = tab?.url ? new URL(tab.url) : undefined;

if (url && /\.pdf$/i.test(url.pathname)) {
  baseName = lastSegment(url).replace(/\.pdf$/i, "");
  fileName.textContent = `${baseName}.pdf`;
  content.hidden = false;

  allowButton.addEventListener("click", async () => {
    // Firefox closes the popup while it asks: once access is given, the next opening converts.
    if (!(await chrome.permissions.request(ALL_SITES))) return;
    permission.hidden = true;
    await convert(url.href);
  });

  if (await chrome.permissions.contains(ALL_SITES)) await convert(url.href);
  else permission.hidden = false;
} else {
  // Not a PDF: open the website, where any PDF can be dropped.
  await openSite();
}
