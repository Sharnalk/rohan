import { OperationError, type OutputFile, type RunContext } from "../operations/types";

/**
 * Client of the rohan processing server (server/), served under /api next to the website.
 * Only used by the operations whose runtime is "server", once the user has allowed it (src/settings.ts).
 */

export interface ServerStatus {
  available: boolean;
  /** Operations whose engine is installed on the server. */
  operations: string[];
  maxBytes: number;
  /** The relay to timestamp authorities and OCSP / CRL services (signatures B-T and B-LT). */
  pki: boolean;
}

const UNAVAILABLE: ServerStatus = { available: false, operations: [], maxBytes: 0, pki: false };

function apiUrl(path: string): string {
  return new URL(`api/${path}`, document.baseURI).href;
}

let status: Promise<ServerStatus> | undefined;

/** What the server can do. Cached: asked once per page load. */
export function serverStatus(): Promise<ServerStatus> {
  status ??= fetch(apiUrl("health"))
    .then(async (response) => {
      if (!response.ok) return UNAVAILABLE;
      const body = (await response.json()) as { operations?: string[]; maxBytes?: number; pki?: boolean };
      return { available: true, operations: body.operations ?? [], maxBytes: body.maxBytes ?? 0, pki: body.pki === true };
    })
    .catch(() => UNAVAILABLE);
  return status;
}

/** "attachment; filename*=UTF-8''report.pdf" → "report.pdf". */
function fileNameFrom(disposition: string | null, fallback: string): string {
  const match = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? "");
  try {
    return match ? decodeURIComponent(match[1]!) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Sends one file to the server and returns the result. The body is the File itself (streamed by the browser),
 * the options go in a header so that they never appear in access logs (passwords).
 */
export async function runOnServer(
  operationId: string,
  file: File,
  options: Record<string, string>,
  { signal, progress }: RunContext,
  fallbackName: string,
): Promise<OutputFile> {
  const server = await serverStatus();
  if (!server.available) throw new OperationError("The rohan server is not reachable from this website.");
  if (!server.operations.includes(operationId)) throw new OperationError("The server cannot run this operation.");
  if (server.maxBytes && file.size > server.maxBytes) {
    throw new OperationError(`The server accepts files up to ${Math.round(server.maxBytes / 1048576)} MB.`);
  }

  progress(undefined, "Uploading and processing on the server");
  const response = await fetch(apiUrl(`run/${encodeURIComponent(operationId)}`), {
    method: "POST",
    body: file,
    signal,
    headers: {
      "Content-Type": "application/octet-stream",
      "X-File-Name": encodeURIComponent(file.name),
      "X-Options": encodeURIComponent(JSON.stringify(options)),
    },
  });
  if (response.status === 429) throw new OperationError(TOO_MANY);
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new OperationError(body.error ?? `The server failed (HTTP ${response.status}).`);
  }
  progress(undefined, "Downloading the result");
  const blob = await response.blob();
  return { name: fileNameFrom(response.headers.get("Content-Disposition"), fallbackName), blob };
}

// Answered by the website's nginx (nginx.conf), which limits requests per visitor.
const TOO_MANY = "Too many requests to the server. Try again in a minute.";

/**
 * Reaches a public PKI service (timestamp authority, OCSP responder, CRL, CA certificate) through the server:
 * those services refuse requests from web pages. Only hashes and public certificate data are sent.
 */
export async function fetchPki(url: string, body?: Uint8Array, contentType?: string): Promise<Uint8Array> {
  const server = await serverStatus();
  if (!server.pki) {
    throw new OperationError("Timestamps and long-term validation need the rohan server, which is not available on this website.");
  }
  const response = await fetch(apiUrl("pki"), {
    method: "POST",
    body: body as Uint8Array<ArrayBuffer> | undefined,
    headers: { "X-Url": encodeURIComponent(url), ...(contentType ? { "Content-Type": contentType } : {}) },
  });
  if (response.status === 429) throw new OperationError(TOO_MANY);
  if (!response.ok) {
    const answer = (await response.json().catch(() => ({}))) as { error?: string };
    throw new OperationError(`${new URL(url).host}: ${answer.error ?? `HTTP ${response.status}`}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}
