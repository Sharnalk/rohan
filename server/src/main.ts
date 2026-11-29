import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, DEFAULT_LIMITS } from "./app.ts";
import { ENGINES } from "./engines.ts";

/**
 * Starts the rohan processing server. Configuration by environment variables:
 *   PORT (3000), ROHAN_TEMP (system temp/rohan), ROHAN_MAX_MB (200), ROHAN_TIMEOUT_S (120), ROHAN_MAX_JOBS (2).
 */

const env = (name: string, fallback: number) => (process.env[name] ? Number(process.env[name]) : fallback);

/** An engine is available when its binary answers `--version`. */
function installed(binary: string): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(binary, ["--version"], { stdio: "ignore", shell: false });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve(false);
    }, 20_000);
    child.on("error", () => resolve(false));
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}

const binaries = [...new Set(ENGINES.map((engine) => engine.binary))];
const found = new Map(await Promise.all(binaries.map(async (binary) => [binary, await installed(binary)] as const)));
const available = new Set(ENGINES.filter((engine) => found.get(engine.binary)).map((engine) => engine.id));

const { server, sweep } = createApp({
  engines: ENGINES,
  available,
  tempRoot: process.env.ROHAN_TEMP ?? join(tmpdir(), "rohan"),
  limits: {
    maxBytes: env("ROHAN_MAX_MB", DEFAULT_LIMITS.maxBytes / 1048576) * 1048576,
    timeoutMs: env("ROHAN_TIMEOUT_S", DEFAULT_LIMITS.timeoutMs / 1000) * 1000,
    maxRunning: env("ROHAN_MAX_JOBS", DEFAULT_LIMITS.maxRunning),
  },
});

await sweep();
setInterval(() => void sweep().catch((error: unknown) => console.error(error)), 10 * 60 * 1000).unref();

const port = env("PORT", 3000);
server.requestTimeout = 0; // long uploads are bounded by the size limit and the job timeout instead
server.listen(port, () => {
  console.log(JSON.stringify({ event: "start", port, engines: Object.fromEntries(found), operations: [...available] }));
});

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
