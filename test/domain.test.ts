import { strToU8, unzipSync, zipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { baseName, detectBytes, extensionOf } from "../src/files/detect";
import { JobQueue, checkJob } from "../src/jobs/queue";
import { safeEntryPath, uniqueNames } from "../src/operations/archives/safe-path";
import { readTar, writeTar } from "../src/operations/archives/tar";
import { unzipFile, zipFiles } from "../src/operations/archives/zip";
import { csvToObjects, guessDelimiter, parseCsv } from "../src/operations/data/csv";
import { base64, csvJson, diffCheck, hashText, jsonFormat, jwtDecode, tomlJson, urlEncode, yamlJson } from "../src/operations/data/text-operations";
import { columnName, writeXlsx } from "../src/operations/data/xlsx";
import { parsePageRanges, parseRotations } from "../src/operations/documents/page-ranges";
import { pdfMerge, pdfOrganize, pdfSplit } from "../src/operations/documents/pdf-pages";
import { writeIco } from "../src/operations/images/ico";
import { stripJpegMetadata, stripPngMetadata } from "../src/operations/images/metadata";
import { targetSize } from "../src/operations/images/transform";
import { parseTime } from "../src/operations/media/ffmpeg";
import { formatsIn, getOperation, rankFor, OPERATIONS, operationsFor } from "../src/operations/registry";
import { TOOL_SLUGS } from "../src/operations/slugs";
import { fromLegacyHash, href, parseRoute } from "../src/web/router";
import { searchOperations } from "../src/operations/search";
import { defaultOptions, type FileOperation, OperationError } from "../src/operations/types";

const context = { signal: new AbortController().signal, progress: () => {} };

describe("file detection", () => {
  it("recognises formats from their content, whatever the name", () => {
    expect(detectBytes(strToU8("%PDF-1.7\n"), "renamed.txt").format).toBe("pdf");
    expect(detectBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), "x").format).toBe("png");
    expect(detectBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "a.png").format).toBe("jpg");
    const mp4 = new Uint8Array([0, 0, 0, 0x20, ...strToU8("ftypisom")]);
    expect(detectBytes(mp4, "clip").format).toBe("mp4");
    const heic = new Uint8Array([0, 0, 0, 0x18, ...strToU8("ftypheic")]);
    expect(detectBytes(heic, "IMG.HEIC").format).toBe("heic");
    expect(detectBytes(new Uint8Array([0x50, 0x4b, 3, 4]), "report.docx").format).toBe("docx");
    expect(detectBytes(new Uint8Array([0x50, 0x4b, 3, 4]), "photos.zip").format).toBe("zip");
    expect(detectBytes(strToU8('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>'), "a").format).toBe("svg");
    expect(detectBytes(strToU8('{"a": 1}'), "data.json").format).toBe("json");
    expect(detectBytes(strToU8("plain"), "notes").format).toBe("txt");
    expect(detectBytes(new Uint8Array([0, 1, 2, 3, 0, 9]), "blob.bin").source).toBe("unknown");
  });

  it("normalises extensions and names", () => {
    expect(extensionOf("Photo.JPEG")).toBe("jpg");
    expect(extensionOf("backup.tar.gz")).toBe("tar.gz");
    expect(baseName("backup.tar.gz")).toBe("backup");
    expect(baseName("report.final.pdf")).toBe("report.final");
    expect(baseName(".env")).toBe(".env");
  });
});

describe("registry and search", () => {
  it("puts the tools that combine files first when several are dropped", () => {
    const pdfTools = operationsFor(["pdf"]).specific;
    expect(rankFor(pdfTools, 2)[0]!.id).toBe("pdf-merge");
    expect(rankFor(pdfTools, 1).at(-1)!.id).toBe("pdf-merge");
  });

  it("lists formats and routes to their pages", () => {
    expect(formatsIn("images")).toEqual(expect.arrayContaining(["avif", "jpg", "png", "webp"]));
    expect(formatsIn("images")).not.toContain("pdf");
    expect(formatsIn()).not.toContain("*");
    expect(parseRoute(href({ page: "format", format: "jpg" }))).toEqual({ page: "format", format: "jpg" });
    expect(parseRoute("/format/exe").page).not.toBe("format");
    expect(parseRoute(href({ page: "tool", id: "pdf-merge" }))).toEqual({ page: "tool", id: "pdf-merge" });
    expect(href({ page: "tool", id: "pdf-merge" })).toBe("/fusionner-pdf");
    expect(fromLegacyHash("#/tool/pdf-merge")).toEqual({ page: "tool", id: "pdf-merge" });
    expect(fromLegacyHash("#/category/data")).toEqual({ page: "category", category: "data" });
    expect(Object.keys(TOOL_SLUGS).sort()).toEqual(OPERATIONS.map((operation) => operation.id).sort());
    expect(new Set(Object.values(TOOL_SLUGS)).size).toBe(OPERATIONS.length);
  });

  it("has unique ids and only known runtimes", () => {
    const ids = OPERATIONS.map((operation) => operation.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const operation of OPERATIONS) {
      if (operation.kind === "file") expect(["worker", "main", "server"]).toContain(operation.runtime);
    }
  });

  it("offers only the operations that fit the files", () => {
    const { specific, generic } = operationsFor(["mp4"]);
    expect(specific.map((operation) => operation.id)).toContain("video-trim");
    expect(specific.map((operation) => operation.id)).not.toContain("pdf-merge");
    expect(generic.map((operation) => operation.id)).toContain("checksum");
    expect(operationsFor(["pdf", "mp4"]).specific).toEqual([]);
  });

  it("finds tools by name, alias and conversion", () => {
    expect(searchOperations("compress pdf")[0]?.id).toBe("pdf-compress");
    expect(searchOperations("mp4 to webm")[0]?.id).toBe("video-convert");
    expect(searchOperations("extract audio")[0]?.id).toBe("video-extract-audio");
    expect(searchOperations("merge documents")[0]?.id).toBe("pdf-merge");
    expect(searchOperations("formater json")[0]?.id).toBe("json-format");
    expect(searchOperations("signature électronique")[0]?.id).toBe("pdf-sign");
    expect(searchOperations("zzzz")).toEqual([]);
    expect(searchOperations("", ["diff"])[0]?.id).toBe("diff");
  });
});

describe("page ranges", () => {
  it("parses pages, ranges and open ranges", () => {
    expect(parsePageRanges("1-3, 5, 8-", 10)).toEqual([[0, 1, 2], [4], [7, 8, 9]]);
    expect(parsePageRanges("all", 3)).toEqual([[0, 1, 2]]);
    expect(parsePageRanges("-2", 5)).toEqual([[0, 1]]);
    expect(() => parsePageRanges("4", 3)).toThrow(OperationError);
    expect(() => parsePageRanges("a", 3)).toThrow(OperationError);
    expect(parseRotations("1:90, 3:-90", 3)).toEqual(new Map([[0, 90], [2, -90]]));
    expect(() => parseRotations("1:45", 3)).toThrow(OperationError);
  });
});

async function pdfWithPages(count: number, size = 200): Promise<File> {
  const doc = await PDFDocument.create();
  for (let index = 0; index < count; index++) doc.addPage([size + index, size]);
  return new File([await doc.save() as Uint8Array<ArrayBuffer>], `doc${count}.pdf`, { type: "application/pdf" });
}

async function pageWidths(blob: Blob): Promise<number[]> {
  const doc = await PDFDocument.load(new Uint8Array(await blob.arrayBuffer()));
  return doc.getPages().map((page) => page.getWidth());
}

describe("PDF operations", () => {
  it("merges in order", async () => {
    const [result] = await pdfMerge.run([await pdfWithPages(2), await pdfWithPages(1, 300)], {}, context);
    expect(await pageWidths(result!.blob)).toEqual([200, 201, 300]);
  });

  it("splits per page and per range", async () => {
    const file = await pdfWithPages(4);
    expect(await pdfSplit.run([file], { mode: "pages" }, context)).toHaveLength(4);
    const parts = await pdfSplit.run([file], { mode: "ranges", ranges: "1-2, 4" }, context);
    expect(parts.map((part) => part.name)).toEqual(["doc4-p1-2.pdf", "doc4-p4.pdf"]);
  });

  it("reorders, deletes and rotates pages", async () => {
    const [result] = await pdfOrganize.run([await pdfWithPages(3)], { pages: "3, 1", rotations: "3:90" }, context);
    const doc = await PDFDocument.load(new Uint8Array(await result!.blob.arrayBuffer()));
    expect(doc.getPages().map((page) => page.getWidth())).toEqual([202, 200]);
    expect(doc.getPage(0).getRotation().angle).toBe(90);
  });

  it("explains a file that is not a PDF", async () => {
    await expect(pdfMerge.run([new File(["hello"], "a.pdf"), new File(["x"], "b.pdf")], {}, context)).rejects.toThrow(/pas un vrai PDF/);
  });
});

describe("job queue", () => {
  const fake = (id: string, run: FileOperation["run"], batch: "each" | "all" = "each"): FileOperation => ({
    kind: "file", id, name: id, description: "", category: "archives", aliases: [], inputs: ["*"], outputs: ["*"], runtime: "main", batch, fields: [], run,
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  it("runs one job per file, reports results and failures", async () => {
    const queue = new JobQueue((operation, files, options, signal, progress) => operation.run(files, options, { signal, progress }));
    const operation = fake("echo", async ([file]) => {
      if (file!.name === "bad") throw new OperationError("bad file");
      return [{ name: file!.name, blob: file! }];
    });
    queue.add(operation, [new File(["a"], "a"), new File(["b"], "bad")], {});
    await settle();
    const states = Object.fromEntries(queue.getJobs().map((job) => [job.inputNames[0], job.state]));
    expect(states).toEqual({ a: "completed", bad: "failed" });
    expect(queue.getJobs().find((job) => job.state === "failed")?.error).toBe("bad file");
  });

  it("cancels running and queued jobs", async () => {
    const queue = new JobQueue((operation, files, options, signal, progress) => operation.run(files, options, { signal, progress }));
    const slow = fake("slow", (_files, _options, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")));
    }));
    const [first, second] = queue.add(slow, [new File(["a"], "a"), new File(["b"], "b")], {});
    queue.cancel(second!.id);
    queue.cancel(first!.id);
    await settle();
    expect(queue.getJobs().map((job) => job.state)).toEqual(["cancelled", "cancelled"]);
  });

  it("checks the files before queueing", async () => {
    const merge = getOperation("pdf-merge") as FileOperation;
    expect(await checkJob(merge, [await pdfWithPages(1)], {})).toMatch(/au moins 2/);
    expect(await checkJob(merge, [await pdfWithPages(1), new File(["hello"], "x.pdf")], {})).toMatch(/TXT file/);
    expect(await checkJob(merge, [await pdfWithPages(1), await pdfWithPages(2)], defaultOptions(merge))).toBeUndefined();
  });
});

describe("archives", () => {
  it("rejects unsafe paths", () => {
    expect(safeEntryPath("../../etc/passwd")).toBeUndefined();
    expect(safeEntryPath("/abs/file.txt")).toBe("abs/file.txt");
    expect(safeEntryPath("C:\\Windows\\x.dll")).toBe("Windows/x.dll");
    expect(safeEntryPath("a/./b//c.txt")).toBe("a/b/c.txt");
    expect(uniqueNames(["a.txt", "A.txt", "a.txt"])).toEqual(["a.txt", "A (2).txt", "a (3).txt"]);
  });

  it("round-trips ZIP files, streamed or not, and skips unsafe entries", async () => {
    const files = [{ name: "a.txt", blob: new Blob(["hello"]) }, { name: "a.txt", blob: new Blob(["again"]) }];
    const zipped = await zipFiles(files);
    expect(Object.keys(unzipSync(new Uint8Array(await zipped.arrayBuffer())))).toEqual(["a.txt", "a (2).txt"]);
    const extracted = await unzipFile(zipped);
    expect(await Promise.all(extracted.files.map((file) => file.blob.text()))).toEqual(["hello", "again"]);

    const evil = new Blob([zipSync({ "../evil.sh": strToU8("rm -rf /"), "ok/fine.txt": strToU8("ok") }) as Uint8Array<ArrayBuffer>]);
    const result = await unzipFile(evil);
    expect(result.files.map((file) => file.name)).toEqual(["ok/fine.txt"]);
    expect(result.skipped).toEqual(["../evil.sh"]);
  });

  it("stops a zip bomb", async () => {
    // 200 MB of zeros compress to ~200 KB: above the inflation ratio limit.
    const bomb = zipSync({ "zeros.bin": new Uint8Array(200 * 1024 * 1024) }, { level: 9 });
    await expect(unzipFile(new Blob([bomb as Uint8Array<ArrayBuffer>]))).rejects.toThrow(/bombe zip/);
  }, 30_000);

  it("round-trips TAR files, long names included", async () => {
    const longName = `${"folder/".repeat(20)}file.txt`;
    const tar = writeTar([{ name: "short.txt", blob: new Blob(["one"]) }, { name: longName, blob: new Blob(["two"]) }]);
    expect(tar.size % 512).toBe(0);
    const entries = await readTar(tar);
    expect(entries.map((entry) => entry.path)).toEqual(["short.txt", longName]);
    expect(await entries[1]!.blob.text()).toBe("two");
  });
});

describe("data tools", () => {
  it("parses CSV with quotes, separators and line breaks", () => {
    expect(guessDelimiter("a;b;c\n1;2;3")).toBe(";");
    expect(parseCsv('name,quote\r\n"Doe, J.","He said ""hi""\nthen left"\n')).toEqual([
      ["name", "quote"],
      ["Doe, J.", 'He said "hi"\nthen left'],
    ]);
    expect(csvToObjects([["a", "b"], ["1"]])).toEqual([{ a: "1", b: "" }]);
  });

  it("writes an XLSX that keeps numbers and leading zeros", async () => {
    expect([columnName(0), columnName(25), columnName(26), columnName(701)]).toEqual(["A", "Z", "AA", "ZZ"]);
    const files = unzipSync(await writeXlsx([["zip", "count"], ["01234", "42"]]));
    const sheet = new TextDecoder().decode(files["xl/worksheets/sheet1.xml"]);
    expect(sheet).toContain('<c r="B2"><v>42</v></c>');
    expect(sheet).toContain("<t xml:space=\"preserve\">01234</t>");
  });

  it("formats and converts text", async () => {
    expect(await jsonFormat.run('{"b":1,"a":[1,2]}', { indent: "2", sort: true })).toBe('{\n  "a": [\n    1,\n    2\n  ],\n  "b": 1\n}\n');
    await expect(jsonFormat.run('{\n  "a": 1,\n}', { indent: "2" })).rejects.toThrow(/ligne 3/);
    expect(await yamlJson.run("a: 1\nb: [x, y]\n", { direction: "yaml-json" })).toBe('{\n  "a": 1,\n  "b": [\n    "x",\n    "y"\n  ]\n}\n');
    expect(await tomlJson.run('title = "x"', { direction: "toml-json" })).toContain('"title": "x"');
    expect(await csvJson.run("a,b\n1,2", { delimiter: "auto", header: true })).toContain('"a": "1"');
    const encoded = await base64.run("héllo 👋", { mode: "encode" });
    expect(await base64.run(encoded, { mode: "decode" })).toBe("héllo 👋");
    expect(await urlEncode.run("a b&c", { mode: "encode-component" })).toBe("a%20b%26c");
    expect(await hashText.run("abc", { algorithm: "sha256" })).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad\n");
    expect(await hashText.run("abc", { algorithm: "md5" })).toBe("900150983cd24fb0d6963f7d28e17f72\n");
    expect(await diffCheck.run("a\nb\n", {}, "a\nc\n")).toBe("  a\n- b\n+ c\n");
  });

  it("decodes a JWT", async () => {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const token = `${part({ alg: "HS256" })}.${part({ sub: "1", exp: 1 })}.sig`;
    const decoded = JSON.parse(await jwtDecode.run(token, {})) as { payload: { sub: string }; dates: { status: string } };
    expect(decoded.payload.sub).toBe("1");
    expect(decoded.dates.status).toBe("expiré");
    await expect(jwtDecode.run("abc", {})).rejects.toThrow(/trois parties/);
  });
});

describe("images and media helpers", () => {
  it("strips JPEG metadata segments and keeps the image data", () => {
    const soi = [0xff, 0xd8];
    const app0 = [0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46];
    const exif = [0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66];
    const scan = [0xff, 0xda, 0x00, 0x02, 1, 2, 3, 0xff, 0xd9];
    const clean = stripJpegMetadata(new Uint8Array([...soi, ...app0, ...exif, ...scan]));
    expect([...clean]).toEqual([...soi, ...app0, ...scan]);
  });

  it("strips PNG text chunks", () => {
    const chunk = (type: string, data: number[]) => {
      const length = [0, 0, 0, data.length];
      return [...length, ...strToU8(type), ...data, 0, 0, 0, 0];
    };
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const png = new Uint8Array([...signature, ...chunk("IHDR", [1]), ...chunk("tEXt", [65]), ...chunk("IDAT", [2]), ...chunk("IEND", [])]);
    expect([...stripPngMetadata(png)]).toEqual([...signature, ...chunk("IHDR", [1]), ...chunk("IDAT", [2]), ...chunk("IEND", [])]);
  });

  it("writes an ICO directory", () => {
    const ico = writeIco([{ size: 16, png: new Uint8Array([1, 2]) }, { size: 256, png: new Uint8Array([3]) }]);
    const view = new DataView(ico.buffer);
    expect(view.getUint16(4, true)).toBe(2);
    expect(ico[22]).toBe(0); // 256 is written as 0
    expect(view.getUint32(6 + 12, true)).toBe(38);
    expect([...ico.subarray(38)]).toEqual([1, 2, 3]);
  });

  it("computes target sizes and times", () => {
    expect(targetSize(4000, 3000, { maxWidth: 1920, maxHeight: 0 })).toEqual({ width: 1920, height: 1440 });
    expect(targetSize(800, 600, { maxWidth: 1920, maxHeight: 0 })).toEqual({ width: 800, height: 600 });
    expect(targetSize(800, 600, { maxWidth: 100, maxHeight: 100, fit: "exact" })).toEqual({ width: 100, height: 100 });
    expect(parseTime("1:02:03.5")).toBe(3723.5);
    expect(parseTime("90")).toBe(90);
    expect(() => parseTime("1:xx")).toThrow(OperationError);
  });
});

describe("conversions", () => {
  it("finds the tool and the preset for « pdf en png »", async () => {
    const { conversionsFrom, presetFor, getOperation } = await import("../src/operations/registry");
    const { parseConversion } = await import("../src/operations/search");
    expect(searchOperations("pdf en png")[0]?.id).toBe("pdf-to-images");
    expect(searchOperations("convertir pdf en jpg")[0]?.id).toBe("pdf-to-images");
    expect(searchOperations("extraire l'audio")[0]?.id).toBe("video-extract-audio");
    expect(parseConversion("Convertir PDF en PNG")).toEqual({ from: "pdf", to: "png" });
    expect(presetFor(getOperation("pdf-to-text")!, "md")).toEqual({ format: "markdown" });
    const fromPdf = conversionsFrom("pdf").map((conversion) => conversion.to);
    expect(fromPdf).toEqual(expect.arrayContaining(["png", "jpg", "webp", "md", "txt", "html"]));
    expect(conversionsFrom("jpg").map((conversion) => conversion.to)).toEqual(expect.arrayContaining(["png", "webp", "pdf"]));
    expect(conversionsFrom("jpg").map((conversion) => conversion.to)).not.toContain("json");
    expect(conversionsFrom("heic").map((conversion) => conversion.to)).toEqual(expect.arrayContaining(["jpg", "png", "pdf"]));
    expect(searchOperations("heic en jpg")[0]?.id).toBe("image-convert");
    expect(conversionsFrom("tiff").map((conversion) => conversion.to)).toEqual(expect.arrayContaining(["jpg", "png", "pdf"]));
  });

  it("reads back an xlsx it wrote, and writes CSV", async () => {
    const { readXlsx, writeXlsx } = await import("../src/operations/data/xlsx");
    const { writeCsv } = await import("../src/operations/data/csv");
    const rows = [["nom", "code"], ["Café & co", "007"], ["a,b", "42"]];
    const [sheet] = await readXlsx(await writeXlsx(rows, "Feuille"));
    expect(sheet).toEqual({ name: "Feuille", rows });
    expect(writeCsv([["a,b", 'x"y'], ["1", ""]])).toBe('"a,b","x""y"\r\n1,\r\n');
  });

  it("turns a JSON array into CSV", async () => {
    const { jsonCsv } = await import("../src/operations/data/text-operations");
    expect(await jsonCsv.run('[{"a":1,"b":"x"},{"b":"y","c":null}]', { delimiter: "," })).toBe("a,b,c\r\n1,x,\r\n,y,\r\n");
  });
});
