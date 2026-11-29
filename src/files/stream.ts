/**
 * Reads a Blob chunk by chunk, so that large files are never held whole in memory.
 * (ReadableStream async iteration is missing from some browsers: the reader is used directly.)
 */
export async function forEachChunk(blob: Blob, onChunk: (chunk: Uint8Array) => void | Promise<void>, signal?: AbortSignal): Promise<void> {
  const reader = blob.stream().getReader();
  try {
    for (;;) {
      if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      const { done, value } = await reader.read();
      if (done) return;
      await onChunk(value);
    }
  } finally {
    reader.releaseLock();
  }
}

/** Pipes a Blob through a CompressionStream / DecompressionStream; the result may be kept on disk by the browser. */
export function transformBlob(blob: Blob, transform: CompressionStream | DecompressionStream, type = ""): Promise<Blob> {
  return new Response(blob.stream().pipeThrough(transform), { headers: type ? { "Content-Type": type } : {} }).blob();
}
