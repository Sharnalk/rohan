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
  if (!server.available) throw new OperationError("Le serveur rohan n'est pas joignable depuis ce site.");
  if (!server.operations.includes(operationId)) throw new OperationError("Le serveur ne sait pas faire cette opération.");
  if (server.maxBytes && file.size > server.maxBytes) {
    throw new OperationError(`Le serveur accepte les fichiers jusqu'à ${Math.round(server.maxBytes / 1048576)} Mo.`);
  }

  progress(undefined, "Envoi et traitement sur le serveur");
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
    throw new OperationError(body.error ?? `Le serveur a échoué (HTTP ${response.status}).`);
  }
  progress(undefined, "Téléchargement du résultat");
  const blob = await response.blob();
  return { name: fileNameFrom(response.headers.get("Content-Disposition"), fallbackName), blob };
}

// Answered by the website's nginx (nginx.conf), which limits requests per visitor.
const TOO_MANY = "Trop de demandes au serveur. Réessayez dans une minute.";

/**
 * Reaches a public PKI service (timestamp authority, OCSP responder, CRL, CA certificate) through the server:
 * those services refuse requests from web pages. Only hashes and public certificate data are sent.
 */
export async function fetchPki(url: string, body?: Uint8Array, contentType?: string): Promise<Uint8Array> {
  const server = await serverStatus();
  if (!server.pki) {
    throw new OperationError("L'horodatage et la validation long terme ont besoin du serveur rohan, qui n'est pas disponible sur ce site.");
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
