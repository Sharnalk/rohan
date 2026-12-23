import { OperationError, type OutputFile, type RunContext } from "../types";

/**
 * Runs FFmpeg, compiled to WebAssembly (ffmpeg.wasm), in a worker of this page.
 *
 * - The input files are *mounted* (WORKERFS), not copied: FFmpeg reads them from the disk as it goes,
 *   so a 2 GB video does not have to fit in memory. Each input gets its own folder (/in0, /in1…) so that
 *   two files with the same name do not clash.
 * - Every file written to /out is a result.
 * - Cancelling terminates the worker, which stops FFmpeg at once and frees its memory.
 * - The engine (about 32 MB) is served by the website itself (vite.config.ts) and cached by the browser.
 *
 * shortcut: the single-threaded build is used, so no COOP/COEP headers are needed; the multi-threaded one is
 * 2–4× faster for video encoding and could be enabled once the website sends those headers.
 */

/** Formats FFmpeg reads: the current ones first, then the older ones (Windows Media, Flash, phones, camcorders, DVD…). */
export const VIDEO_FORMATS = ["mp4", "mov", "webm", "mkv", "avi", "wmv", "flv", "3gp", "mpg", "ts", "ogv", "rm", "mxf", "dv"];
export const AUDIO_FORMATS = [
  "mp3", "wav", "flac", "ogg", "opus", "m4a", "aac", "wma", "aiff", "au", "amr", "ac3", "mp2", "caf", "voc", "mka", "ape", "wv", "dts",
];

const ENGINE_URL = (file: string) => new URL(`ffmpeg/${file}`, document.baseURI).href;

export interface FfmpegRun {
  files: File[];
  /** FFmpeg arguments; `inputs` are the paths of the mounted files, in order. Outputs go to /out/<name>. */
  args(inputs: string[]): string[];
  /** Extra files written before the run (a concat list…), by path. */
  extraFiles?: (inputs: string[]) => Record<string, string>;
  /** Exit codes treated as success (media-info expects 1: "no output file"). */
  okCodes?: number[];
}

export async function runFfmpeg(run: FfmpegRun, { signal, progress }: RunContext): Promise<{ outputs: OutputFile[]; log: string[] }> {
  const { FFmpeg, FFFSType } = await import("@ffmpeg/ffmpeg");
  const ffmpeg = new FFmpeg();
  const log: string[] = [];
  ffmpeg.on("log", ({ message }) => {
    log.push(message);
    if (log.length > 400) log.shift();
  });
  ffmpeg.on("progress", ({ progress: fraction }) => {
    if (fraction >= 0 && fraction <= 1) progress(fraction, `Traitement · ${Math.round(fraction * 100)} %`);
  });
  const abort = () => ffmpeg.terminate();
  signal.addEventListener("abort", abort);

  try {
    progress(undefined, "Chargement de FFmpeg");
    await ffmpeg.load({ coreURL: ENGINE_URL("ffmpeg-core.js"), wasmURL: ENGINE_URL("ffmpeg-core.wasm") });

    const inputs: string[] = [];
    for (const [index, file] of run.files.entries()) {
      const folder = `/in${index}`;
      await ffmpeg.createDir(folder);
      await ffmpeg.mount(FFFSType.WORKERFS, { files: [file] }, folder);
      inputs.push(`${folder}/${file.name}`);
    }
    await ffmpeg.createDir("/out");
    for (const [path, content] of Object.entries(run.extraFiles?.(inputs) ?? {})) await ffmpeg.writeFile(path, content);

    progress(undefined, "Traitement");
    const code = await ffmpeg.exec(["-hide_banner", "-y", ...run.args(inputs)]);
    if (!(run.okCodes ?? [0]).includes(code)) throw new OperationError(`FFmpeg a échoué : ${explain(log)}`);

    const outputs: OutputFile[] = [];
    for (const node of await ffmpeg.listDir("/out")) {
      if (node.isDir) continue;
      const data = await ffmpeg.readFile(`/out/${node.name}`);
      outputs.push({ name: node.name, blob: new Blob([data as Uint8Array<ArrayBuffer>]) });
    }
    return { outputs: outputs.sort((a, b) => a.name.localeCompare(b.name)), log };
  } catch (error) {
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    throw error;
  } finally {
    signal.removeEventListener("abort", abort);
    ffmpeg.terminate();
  }
}

/** The most useful line of FFmpeg's log: the last one that reads like an error. */
function explain(log: string[]): string {
  const errors = log.filter((line) => /error|invalid|not found|unknown|does not|cannot|failed|no such/i.test(line));
  return (errors.at(-1) ?? log.at(-1) ?? "erreur inconnue").replace(/^\[[^\]]+\]\s*/, "").trim();
}

/** "1:02:03.5", "2:03" or "123.5" → seconds. */
export function parseTime(text: string): number {
  const parts = text.trim().split(":");
  if (parts.length > 3 || parts.some((part) => !/^\d+(\.\d+)?$/.test(part))) {
    throw new OperationError(`« ${text} » n'est pas un temps comme 1:23 ou 83.5.`);
  }
  return parts.reduce((total, part) => total * 60 + Number(part), 0);
}

/** Video and audio encoders for each output container. */
export function encoderArgs(ext: string, options: { crf?: number } = {}): string[] {
  const crf = String(options.crf ?? 23);
  switch (ext) {
    case "webm":
      // VP8 at "realtime": VP9 is far too slow in WebAssembly. VP8 needs a bitrate ceiling with -crf.
      return ["-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8", "-crf", "10", "-b:v", "3M", "-c:a", "libvorbis"];
    case "mkv":
    case "mov":
    case "mp4":
    case "ts":
    case "3gp":
      return ["-c:v", "libx264", "-preset", "veryfast", "-crf", crf, "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", ...(ext === "mp4" || ext === "mov" ? ["-movflags", "+faststart"] : [])];
    case "avi":
      // MPEG-4 Part 2 + MP3 (“DivX”): what the players that still need AVI can read.
      return ["-c:v", "mpeg4", "-vtag", "XVID", "-q:v", "4", "-c:a", "libmp3lame", "-b:a", "192k"];
    case "wmv":
      return ["-c:v", "wmv2", "-b:v", "3M", "-c:a", "wmav2", "-b:a", "160k", "-ar", "44100"];
    case "flv":
      return ["-c:v", "flv", "-q:v", "4", "-c:a", "libmp3lame", "-b:a", "160k", "-ar", "44100"];
    case "mpg":
      // MPEG-2 only allows a few frame rates: 25 is one of them.
      return ["-c:v", "mpeg2video", "-q:v", "4", "-r", "25", "-c:a", "mp2", "-b:a", "192k", "-ar", "48000"];
    case "ogv":
      return ["-c:v", "libtheora", "-q:v", "7", "-c:a", "libvorbis"];
    default:
      throw new OperationError(`Format vidéo inconnu « ${ext} ».`);
  }
}

export function audioEncoderArgs(ext: string, bitrate = "192k"): string[] {
  switch (ext) {
    case "mp3":
      return ["-c:a", "libmp3lame", "-b:a", bitrate];
    case "m4a":
    case "aac":
      return ["-c:a", "aac", "-b:a", bitrate];
    case "ogg":
      return ["-c:a", "libvorbis", "-b:a", bitrate];
    case "opus":
      return ["-c:a", "libopus", "-b:a", bitrate];
    case "wav":
      return ["-c:a", "pcm_s16le"];
    case "flac":
      return ["-c:a", "flac"];
    case "aiff":
    case "au":
      return ["-c:a", "pcm_s16be"];
    case "wma":
      return ["-c:a", "wmav2", "-b:a", bitrate, "-ar", "44100"];
    case "ac3":
    case "mp2":
      return ["-c:a", ext, "-b:a", bitrate, "-ar", "48000"];
    default:
      throw new OperationError(`Format audio inconnu « ${ext} ».`);
  }
}

/** Keeps the lines of FFmpeg's log that describe the inputs: "Input #0, …", "Duration:", "Stream #0:0…". */
export function describeInputs(log: string[]): string {
  const start = log.findIndex((line) => line.startsWith("Input #"));
  if (start < 0) throw new OperationError("FFmpeg n'a pas pu lire ce fichier.");
  const lines = log.slice(start).filter((line) => !/^At least one output|^Output #|^Press \[q\]/.test(line));
  return lines.join("\n").trim() + "\n";
}
