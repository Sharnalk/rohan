import { lookup, type LookupAddress } from "node:dns";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";

/**
 * Relay to the public PKI services a signature needs: timestamp authorities, OCSP responders, CRLs and
 * CA certificates. Browsers cannot reach them directly (they send no CORS headers).
 *
 * Only hashes, certificates and revocation data go through: never the document.
 *
 * Protection against server-side request forgery (the URLs come from the client):
 * - http and https only, on ports 80, 443 or above 1023 (some OCSP responders use 2560…), never 22, 25…;
 * - every address the host name resolves to must be public, checked in the DNS lookup used for the connection
 *   itself (no gap between the check and the connection for DNS rebinding);
 * - only the two PKI request types can be POSTed; answers are capped in size and time; redirects re-checked.
 */

const BLOCKED = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) BLOCKED.addSubnet(network, prefix, "ipv4");
for (const [network, prefix] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96], ["2001:db8::", 32]] as const) {
  BLOCKED.addSubnet(network, prefix, "ipv6");
}

export function isPublicAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return isPublicAddress(mapped[1]!);
  const family = isIP(address);
  if (family === 0) return false;
  return !BLOCKED.check(address, family === 4 ? "ipv4" : "ipv6");
}

export class PkiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const PKI_LIMITS = { maxAnswerBytes: 12 * 1024 * 1024, timeoutMs: 15_000, maxRedirects: 3 };
export const PKI_REQUEST_TYPES = ["application/ocsp-request", "application/timestamp-query"];

type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/** DNS lookup that refuses private, loopback and link-local addresses. */
function publicLookup(hostname: string, options: { all?: boolean; family?: number }, callback: LookupCallback): void {
  lookup(hostname, { all: true, family: options.family ?? 0 }, (error, addresses) => {
    if (error) return callback(error, "");
    if (addresses.length === 0 || addresses.some((entry) => !isPublicAddress(entry.address))) {
      return callback(Object.assign(new Error("Blocked address"), { code: "EBLOCKED" }), "");
    }
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0]!.address, addresses[0]!.family);
  });
}

/** Fetches a PKI URL (GET without body, POST with one of PKI_REQUEST_TYPES). */
export async function fetchPki(rawUrl: string, body?: Buffer, contentType?: string, redirects = PKI_LIMITS.maxRedirects): Promise<Buffer> {
  try {
    return await fetchOnce(rawUrl, body, contentType, redirects, 0);
  } catch (error) {
    // A connection reset or refused: try once more over IPv4 (some services have a flaky IPv6 path).
    if (error instanceof PkiError && error.message === UNREACHABLE) return fetchOnce(rawUrl, body, contentType, redirects, 4);
    throw error;
  }
}

const UNREACHABLE = "Le service est injoignable.";

function fetchOnce(rawUrl: string, body: Buffer | undefined, contentType: string | undefined, redirects: number, family: 0 | 4): Promise<Buffer> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return Promise.reject(new PkiError(400, "URL invalide."));
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return Promise.reject(new PkiError(400, "Seules les URL http et https sont acceptées."));
  const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
  if (port !== 80 && port !== 443 && port < 1024) return Promise.reject(new PkiError(403, "Ce port n'est pas autorisé."));
  if (url.username || url.password) return Promise.reject(new PkiError(400, "Pas d'identifiants dans les URL."));
  // An IP address in the URL skips the DNS lookup: check it here.
  const literal = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(literal) && !isPublicAddress(literal)) return Promise.reject(new PkiError(403, "Cette adresse n'est pas publique."));
  if (body && !PKI_REQUEST_TYPES.includes(contentType ?? "")) return Promise.reject(new PkiError(400, "Type de requête non pris en charge."));

  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      {
        method: body ? "POST" : "GET",
        lookup: publicLookup as never,
        family,
        timeout: PKI_LIMITS.timeoutMs,
        headers: { "User-Agent": "rohan-pki", ...(body ? { "Content-Type": contentType, "Content-Length": body.length } : {}) },
      },
      (response: IncomingMessage) => {
        const status = response.statusCode ?? 0;
        if (status >= 300 && status < 400 && response.headers.location) {
          response.resume();
          if (redirects <= 0) return reject(new PkiError(502, "Trop de redirections."));
          return resolve(fetchOnce(new URL(response.headers.location, url).href, body, contentType, redirects - 1, family));
        }
        if (status !== 200) {
          response.resume();
          return reject(new PkiError(502, `Le service a répondu HTTP ${status}.`));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > PKI_LIMITS.maxAnswerBytes) {
            request.destroy();
            reject(new PkiError(502, "La réponse est trop volumineuse."));
          } else {
            chunks.push(chunk);
          }
        });
        response.on("end", () => resolve(Buffer.concat(chunks)));
        response.on("error", () => reject(new PkiError(502, "Le service a fermé la connexion.")));
      },
    );
    request.on("timeout", () => request.destroy(new PkiError(504, "Le service n'a pas répondu à temps.")));
    request.on("error", (error: NodeJS.ErrnoException) => {
      if (error instanceof PkiError) return reject(error);
      reject(error.code === "EBLOCKED" ? new PkiError(403, "Cette adresse n'est pas publique.") : new PkiError(502, UNREACHABLE));
    });
    request.end(body);
  });
}
