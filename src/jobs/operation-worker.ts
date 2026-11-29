/// <reference lib="webworker" />
import { getOperation } from "../operations/registry";
import { OperationError, type Options, type OutputFile } from "../operations/types";

/** Runs one operation off the main thread (see run-in-worker.ts). */

export interface WorkerRequest {
  operationId: string;
  files: File[];
  options: Options;
}

export type WorkerMessage =
  | { type: "progress"; fraction: number | undefined; label?: string }
  | { type: "done"; outputs: OutputFile[] }
  | { type: "error"; message: string; userFacing: boolean };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: WorkerMessage) => scope.postMessage(message);

scope.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    const operation = getOperation(data.operationId);
    if (!operation || operation.kind !== "file") throw new OperationError(`Unknown operation "${data.operationId}".`);
    // Cancellation terminates this worker: the signal never fires here.
    const signal = new AbortController().signal;
    const outputs = await operation.run(data.files, data.options, {
      signal,
      progress: (fraction, label) => post({ type: "progress", fraction, label }),
    });
    post({ type: "done", outputs });
  } catch (error) {
    if (!(error instanceof OperationError)) console.error(error);
    post({ type: "error", message: error instanceof Error ? error.message : String(error), userFacing: error instanceof OperationError });
  }
};
