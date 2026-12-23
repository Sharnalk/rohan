import { spawn } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, open, readdir, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Engine } from "./engines.ts";
import { fetchPki, PkiError } from "./pki-proxy.ts";

/**
 * The rohan processing server: runs native engines (Ghostscript, qpdf, LibreOffice) on one file at a time.
 *
 * Privacy and safety rules:
 * - Each job gets its own temporary folder, deleted as soon as the response is sent (or the client leaves).
 *   Folders left by a crash are swept at startup and every few minutes.
 * - Nothing is logged about the content or the name of the files: only the operation, the size and the time.
 * - Limits: file size, run time, jobs running at once, jobs waiting. Error messages never show paths.
 */

export interface Limits {
  maxBytes: number;
  timeoutMs: number;
  maxRunning: number;
  maxWaiting: number;
  /** Folders older than this are deleted by the sweep. */
  maxAgeMs: number;
}

export const DEFAULT_LIMITS: Limits = {
  maxBytes: 200 * 1024 * 1024,
  timeoutMs: 120_000,
  maxRunning: 2,
  maxWaiting: 20,
  maxAgeMs: 60 * 60 * 1000,
};

export interface AppOptions {
  engines: Engine[];
  /** Engine ids whose binary is installed. */
  available: Set<string>;
  tempRoot: string;
  limits?: Partial<Limits>;
  log?: (entry: Record<string, unknown>) => void;
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** A counting semaphore: at most `max` jobs run, the others wait in order. */
class Slots {
  running = 0;
  private waiting: (() => void)[] = [];
  private readonly max: number;
  constructor(max: number) {
    this.max = max;
  }
  get waitingCount(): number {
    return this.waiting.length;
  }
  async acquire(): Promise<void> {
    if (this.running < this.max) {
      this.running++;
      return;
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }
  release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.running--;
  }
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  response.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text), "Cache-Control": "no-store" });
  response.end(text);
}

function decodeHeader(value: string | string[] | undefined): string {
  try {
    return decodeURIComponent(Array.isArray(value) ? (value[0] ?? "") : (value ?? ""));
  } catch {
    throw new HttpError(400, "En-têtes de requête invalides.");
  }
}

/** Last segment of the name, without characters that are unsafe in a header or a file name. */
function cleanName(name: string): string {
  const last = name.split(/[\\/]/).pop() ?? "";
  return last.replace(/[\u0000-\u001f"<>|:*?]/g, "_").slice(0, 200) || "file";
}

function parseOptions(engine: Engine, header: string): Record<string, string> {
  if (header.length > 4096) throw new HttpError(400, "Options trop longues.");
  let raw: unknown;
  try {
    raw = header ? JSON.parse(header) : {};
  } catch {
    throw new HttpError(400, "Options invalides.");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new HttpError(400, "Options invalides.");
  const options: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    const check = engine.options[key];
    if (!check || typeof value !== "string" || !check(value)) throw new HttpError(400, `Option invalide « ${key} ».`);
    options[key] = value;
  }
  return options;
}

/** Runs the command; kills it (and its children) on timeout or when `signal` fires. */
function runCommand(binary: string, args: string[], cwd: string, timeoutMs: number, signal: AbortSignal): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, {
      cwd,
      shell: false,
      stdio: "ignore",
      // Own process group, so that LibreOffice's child processes are killed with it.
      detached: process.platform !== "win32",
      // UTF-8: bsdtar refuses file names with accents otherwise.
      env: { PATH: process.env.PATH ?? "", HOME: cwd, TMPDIR: cwd, LANG: "C.UTF-8" },
    });
    const kill = () => {
      try {
        if (child.pid && process.platform !== "win32") process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        // Already gone.
      }
    };
    // On timeout, answer only once the process is gone: its folder can then be deleted (Windows locks it).
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, timeoutMs);
    signal.addEventListener("abort", kill);
    child.on("error", () => {
      clearTimeout(timer);
      reject(new HttpError(500, "Le moteur n'a pas pu démarrer."));
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", kill);
      if (timedOut) reject(new HttpError(504, "Le traitement a pris trop de temps."));
      else resolve(code ?? -1);
    });
  });
}

export function createApp(options: AppOptions): { server: Server; sweep(): Promise<void>; slots: Slots } {
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const log = options.log ?? ((entry) => console.log(JSON.stringify({ time: new Date().toISOString(), ...entry })));
  const engines = new Map(options.engines.map((engine) => [engine.id, engine]));
  const slots = new Slots(limits.maxRunning);
  const stats = { completed: 0, failed: 0 };

  async function sweep(): Promise<void> {
    await mkdir(options.tempRoot, { recursive: true });
    for (const name of await readdir(options.tempRoot)) {
      const path = join(options.tempRoot, name);
      const info = await stat(path).catch(() => undefined);
      if (info && Date.now() - info.mtimeMs > limits.maxAgeMs) await rm(path, { recursive: true, force: true });
    }
  }

  async function run(request: IncomingMessage, response: ServerResponse, engine: Engine): Promise<void> {
    const started = Date.now();
    const declared = Number(request.headers["content-length"] ?? NaN);
    if (declared > limits.maxBytes) throw new HttpError(413, `Fichiers jusqu'à ${Math.round(limits.maxBytes / 1048576)} Mo.`);
    if (slots.waitingCount >= limits.maxWaiting) throw new HttpError(503, "Le serveur est occupé. Réessayez dans une minute.");

    const name = cleanName(decodeHeader(request.headers["x-file-name"]));
    const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
    if (!engine.inputs.includes(ext)) throw new HttpError(415, `Cet outil prend des fichiers ${engine.inputs.join(", ").toUpperCase()}.`);
    const engineOptions = parseOptions(engine, decodeHeader(request.headers["x-options"]));

    // The client may leave at any time: everything stops and the folder is deleted.
    const abort = new AbortController();
    response.on("close", () => abort.abort());

    const dir = await mkdtemp(join(options.tempRoot, "job-"));
    let size = 0;
    try {
      const input = join(dir, `input.${ext}`);
      await pipeline(
        request,
        async function* (source) {
          for await (const chunk of source as AsyncIterable<Buffer>) {
            size += chunk.length;
            if (size > limits.maxBytes) throw new HttpError(413, `Fichiers jusqu'à ${Math.round(limits.maxBytes / 1048576)} Mo.`);
            yield chunk;
          }
        },
        createWriteStream(input),
        { signal: abort.signal },
      );
      if (size === 0) throw new HttpError(400, "Le fichier est vide.");
      if (engine.signature) {
        const handle = await open(input);
        const head = Buffer.alloc(engine.signature.length);
        await handle.read(head, 0, head.length, 0);
        await handle.close();
        if (head.toString("latin1") !== engine.signature) throw new HttpError(415, "Le contenu du fichier ne correspond pas à son type.");
      }

      await slots.acquire();
      let code: number;
      const command = engine.command(dir, input, engineOptions);
      try {
        if (abort.signal.aborted) throw new HttpError(499, "Annulé.");
        for (const [file, content] of Object.entries(command.files ?? {})) await writeFile(join(dir, file), content, { mode: 0o600 });
        code = await runCommand(command.binary, command.args, dir, limits.timeoutMs, abort.signal);
      } finally {
        slots.release();
      }
      const result = await stat(command.output).catch(() => undefined);
      if (!(command.okCodes ?? [0]).includes(code) || !result?.isFile() || result.size === 0) {
        throw new HttpError(422, engine.id === "pdf-unlock" ? "Mot de passe incorrect, ou PDF endommagé." : "Le moteur n'a pas pu traiter ce fichier.");
      }

      const base = name.includes(".") ? name.slice(0, name.lastIndexOf(".")) : name;
      response.writeHead(200, {
        "Content-Type": engine.contentType(engineOptions),
        "Content-Length": result.size,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(engine.outputName(base, engineOptions))}`,
        "Cache-Control": "no-store",
      });
      await pipeline(createReadStream(command.output), response);
      stats.completed++;
      log({ event: "job", operation: engine.id, bytes: size, ms: Date.now() - started, status: 200 });
    } catch (error) {
      stats.failed++;
      log({ event: "job", operation: engine.id, bytes: size, ms: Date.now() - started, status: error instanceof HttpError ? error.status : 500 });
      throw error;
    } finally {
      // A failed deletion must not hide the real outcome: the sweep will retry.
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch((error: unknown) => console.error(error));
    }
  }

  /** Max PKI relays at once: each is small, but must not pile up. */
  let pkiRunning = 0;
  const MAX_PKI_RUNNING = 8;
  const MAX_PKI_REQUEST_BYTES = 64 * 1024;

  /** Relays a TSA / OCSP / CRL / CA request (see pki-proxy.ts). Body: the request DER, or empty for a GET. */
  async function relayPki(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (pkiRunning >= MAX_PKI_RUNNING) throw new HttpError(503, "Le serveur est occupé. Réessayez dans une minute.");
    pkiRunning++;
    const started = Date.now();
    let host = "";
    try {
      const target = decodeHeader(request.headers["x-url"]);
      host = URL.canParse(target) ? new URL(target).host : "";
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of request as AsyncIterable<Buffer>) {
        size += chunk.length;
        if (size > MAX_PKI_REQUEST_BYTES) throw new HttpError(413, "Requête trop volumineuse.");
        chunks.push(chunk);
      }
      const body = size > 0 ? Buffer.concat(chunks) : undefined;
      const answer = await fetchPki(target, body, request.headers["content-type"]).catch((error: unknown) => {
        throw error instanceof PkiError ? new HttpError(error.status, error.message) : error;
      });
      response.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": answer.length, "Cache-Control": "no-store" });
      response.end(answer);
      log({ event: "pki", host, ms: Date.now() - started, status: 200 });
    } catch (error) {
      log({ event: "pki", host, ms: Date.now() - started, status: error instanceof HttpError ? error.status : 500 });
      throw error;
    } finally {
      pkiRunning--;
    }
  }

  const server = createServer(async (request, response) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (request.method === "GET" && url.pathname === "/api/health") {
        return sendJson(response, 200, {
          operations: [...engines.keys()].filter((id) => options.available.has(id)),
          maxBytes: limits.maxBytes,
          queue: { running: slots.running, waiting: slots.waitingCount, maxRunning: limits.maxRunning },
          jobs: stats,
          pki: true,
        });
      }
      if (request.method === "POST" && url.pathname === "/api/pki") return await relayPki(request, response);
      const match = /^\/api\/run\/([a-z0-9-]+)$/.exec(url.pathname);
      if (match && request.method === "POST") {
        const engine = engines.get(match[1]!);
        if (!engine || !options.available.has(engine.id)) throw new HttpError(404, "Cet outil n'est pas disponible sur ce serveur.");
        return await run(request, response, engine);
      }
      throw new HttpError(404, "Introuvable.");
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      if (response.headersSent) return void response.destroy();
      // Drain what the client still sends, so that it reads our answer instead of a reset connection.
      request.resume();
      const status = error instanceof HttpError ? error.status : 500;
      sendJson(response, status, { error: error instanceof HttpError ? error.message : "Erreur interne." });
    }
  });

  return { server, sweep, slots };
}
