import { describe, expect, it } from "vitest";
import { runWorkflow } from "../src/jobs/workflow";
import type { FileOperation, Options, OutputFile } from "../src/operations/types";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const png = (name: string) => new File([PNG], name, { type: "image/png" });
const context = { signal: new AbortController().signal, progress: () => {} };

/** Records the calls instead of running the tools: the chaining is what is tested here. */
function fakeExecute() {
  const calls: { id: string; names: string[]; options: Options }[] = [];
  const execute = async (operation: FileOperation, files: File[], options: Options): Promise<OutputFile[]> => {
    calls.push({ id: operation.id, names: files.map((file) => file.name), options });
    if (operation.id === "images-to-pdf") return [{ name: "all.pdf", blob: new Blob(["%PDF-1.7"], { type: "application/pdf" }) }];
    return files.map((file) => ({ name: `small-${file.name}`, blob: file }));
  };
  return { calls, execute };
}

describe("workflows", () => {
  it("feeds each step with the previous results, keeping each step's batching", async () => {
    const { calls, execute } = fakeExecute();
    const outputs = await runWorkflow(
      [{ operationId: "image-resize", options: { maxWidth: 800 } }, { operationId: "images-to-pdf", options: { page: "a4" } }],
      [png("a.png"), png("b.png")],
      context,
      execute,
    );
    expect(calls.map((call) => [call.id, call.names])).toEqual([
      ["image-resize", ["a.png"]],
      ["image-resize", ["b.png"]],
      ["images-to-pdf", ["small-a.png", "small-b.png"]],
    ]);
    expect(calls[0]!.options.maxWidth).toBe(800);
    expect(calls[2]!.options.page).toBe("a4");
    expect(outputs.map((output) => output.name)).toEqual(["all.pdf"]);
  });

  it("stops with the step name when a step cannot take the files", async () => {
    const { execute } = fakeExecute();
    await expect(
      runWorkflow([{ operationId: "images-to-pdf", options: {} }, { operationId: "image-resize", options: {} }], [png("a.png")], context, execute),
    ).rejects.toThrow(/^Étape 2\/2 · Redimensionner une image : .*PDF/);
  });
});
