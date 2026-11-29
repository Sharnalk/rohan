import { OperationError, type Options, type OutputFile } from "../operations/types";
import type { WorkerMessage, WorkerRequest } from "./operation-worker";

/**
 * Runs an operation in a Web Worker: a fresh worker per job, so cancelling = terminating it,
 * which stops the work at once and frees its memory. Files are passed by reference (structured clone of File).
 */
export function runInWorker(
  operationId: string,
  files: File[],
  options: Options,
  signal: AbortSignal,
  progress: (fraction: number | undefined, label?: string) => void,
): Promise<OutputFile[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./operation-worker.ts", import.meta.url), { type: "module" });
    const stop = () => {
      worker.terminate();
      signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      stop();
      reject(new DOMException("Cancelled", "AbortError"));
    };
    signal.addEventListener("abort", onAbort);

    worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
      if (data.type === "progress") return progress(data.fraction, data.label);
      stop();
      if (data.type === "done") resolve(data.outputs);
      else reject(data.userFacing ? new OperationError(data.message) : new Error(data.message));
    };
    worker.onerror = (event) => {
      stop();
      reject(new Error(event.message || "The worker crashed."));
    };
    const request: WorkerRequest = { operationId, files, options };
    worker.postMessage(request);
  });
}
