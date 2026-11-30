import { mkdtempSync, readdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../server/src/app.ts";
import type { Engine } from "../server/src/engines.ts";
import { isPublicAddress } from "../server/src/pki-proxy.ts";

/** Fake engines: Node itself stands for Ghostscript & co. */
const copy: Engine = {
  id: "copy",
  inputs: ["pdf"],
  signature: "%PDF",
  binary: process.execPath,
  options: { mode: (value) => value === "upper" || value === "same" },
  command: (dir, input) => ({
    binary: process.execPath,
    args: ["-e", "require('fs').copyFileSync(process.argv[1], process.argv[2])", input, `${dir}/output.pdf`],
    output: `${dir}/output.pdf`,
  }),
  outputName: (base) => `${base}-copy.pdf`,
  contentType: () => "application/pdf",
};

const slow: Engine = {
  ...copy,
  id: "slow",
  command: (dir) => ({ binary: process.execPath, args: ["-e", "setTimeout(() => {}, 10000)"], output: `${dir}/never.pdf` }),
};

const tempRoot = mkdtempSync(join(tmpdir(), "rohan-test-"));
const { server } = createApp({
  engines: [copy, slow],
  available: new Set(["copy", "slow"]),
  tempRoot,
  limits: { maxBytes: 1024, timeoutMs: 500 },
  log: () => {},
});
let base = "";

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

/** The folder is deleted just after the response is sent. */
async function expectNoJobFolder(): Promise<void> {
  for (let attempt = 0; attempt < 50 && readdirSync(tempRoot).length > 0; attempt++) await new Promise((resolve) => setTimeout(resolve, 20));
  expect(readdirSync(tempRoot)).toEqual([]);
}

function post(operation: string, body: BodyInit, name = "report.pdf", options = {}) {
  return fetch(`${base}/api/run/${operation}`, {
    method: "POST",
    body,
    headers: { "X-File-Name": encodeURIComponent(name), "X-Options": encodeURIComponent(JSON.stringify(options)) },
  });
}

describe("processing server", () => {
  it("lists the available operations", async () => {
    const health = (await (await fetch(`${base}/api/health`)).json()) as { operations: string[]; maxBytes: number };
    expect(health.operations).toEqual(["copy", "slow"]);
    expect(health.maxBytes).toBe(1024);
  });

  it("runs a job, names the result and deletes its folder", async () => {
    const response = await post("copy", "%PDF-1.7 hello", "My report é.pdf", { mode: "same" });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("%PDF-1.7 hello");
    expect(response.headers.get("content-disposition")).toBe(`attachment; filename*=UTF-8''${encodeURIComponent("My report é-copy.pdf")}`);
    await expectNoJobFolder();
  });

  it("rejects bad requests with clear errors and no path", async () => {
    expect((await post("nope", "%PDF")).status).toBe(404);
    expect((await post("copy", "%PDF", "x.exe")).status).toBe(415);
    expect((await post("copy", "not a pdf")).status).toBe(415);
    const badOption = await post("copy", "%PDF", "a.pdf", { mode: "rm -rf" });
    expect(badOption.status).toBe(400);
    expect(((await badOption.json()) as { error: string }).error).toBe("Option invalide « mode ».");
    const tooBig = await post("copy", "%PDF" + "x".repeat(2000));
    expect(tooBig.status).toBe(413);
    await expectNoJobFolder();
  });

  it("kills a job that runs too long", async () => {
    const response = await post("slow", "%PDF-1.7");
    expect(response.status).toBe(504);
    await expectNoJobFolder();
  });

  it("relays PKI requests only to public addresses", async () => {
    const relay = (url: string, body?: string, type?: string) =>
      fetch(`${base}/api/pki`, { method: "POST", body, headers: { "X-Url": encodeURIComponent(url), ...(type ? { "Content-Type": type } : {}) } });
    expect((await relay(`${base}/api/health`)).status).toBe(403); // the server itself
    expect((await relay("http://localhost/")).status).toBe(403); // resolves to a loopback address
    expect((await relay("http://[::1]/")).status).toBe(403);
    expect((await relay("http://169.254.169.254/latest/meta-data/")).status).toBe(403); // cloud metadata
    expect((await relay("http://example.com:22/")).status).toBe(403);
    expect((await relay("file:///etc/passwd")).status).toBe(400);
    expect((await relay("http://example.com/", "x", "text/plain")).status).toBe(400);
  });
});

describe("public address check", () => {
  it("blocks private, loopback, link-local and mapped addresses", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1"]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
    for (const address of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) expect(isPublicAddress(address), address).toBe(true);
  });
});
