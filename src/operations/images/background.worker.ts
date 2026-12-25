import * as ort from "onnxruntime-web/wasm";
import { cleanMask } from "./clean-mask";

export interface SubjectRequest { modelUrl: string; pixels: Float32Array<ArrayBuffer>; size: number }
export type SubjectAnswer = { downloaded: number | undefined } | { searching: true } | { mask: Float32Array<ArrayBuffer> } | { missingModel: true } | { error: string };

const answer = (message: SubjectAnswer, transfer: Transferable[] = []) => self.postMessage(message, { transfer });

// In a worker of its own: finding the subject takes several seconds, which would freeze the page. Cancelling = terminating it.
self.onmessage = async ({ data: { modelUrl, pixels, size } }: MessageEvent<SubjectRequest>) => {
  try {
    const model = await download(modelUrl);
    if (!model) return answer({ missingModel: true });
    answer({ searching: true });
    // More threads need cross-origin isolation headers, which the site does without.
    ort.env.wasm.numThreads = 1;
    // One image per worker: keeping memory for the next run would only raise the peak.
    const session = await ort.InferenceSession.create(model, { enableCpuMemArena: false, enableMemPattern: false });
    const outputs = await session.run({ [session.inputNames[0]!]: new ort.Tensor("float32", pixels, [1, 3, size, size]) });
    const mask = cleanMask(outputs[session.outputNames[0]!]!.data as Float32Array, size);
    answer({ mask }, [mask.buffer]);
  } catch (error) {
    answer({ error: error instanceof Error ? error.message : String(error) });
  }
};

/** The model, or undefined when the site does not have it. The browser keeps the download in its own cache. */
async function download(url: string): Promise<Uint8Array | undefined> {
  const response = await fetch(url);
  // Without the file, the site answers with its home page.
  if (!response.ok || !response.body || response.headers.get("content-type")?.includes("text/html")) return undefined;
  const total = Number(response.headers.get("content-length"));
  let received = 0;
  const counted = response.body.pipeThrough(new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      received += chunk.length;
      answer({ downloaded: total ? Math.min(1, received / total) : undefined });
      controller.enqueue(chunk);
    },
  }));
  return new Uint8Array(await new Response(counted).arrayBuffer());
}
