import { baseName, extensionOf } from "../../files/detect";
import { booleanOption, type FileOperation, numberOption, OperationError, type Options, stringOption } from "../types";
import { audioEncoderArgs, describeInputs, encoderArgs, parseTime, runFfmpeg } from "./ffmpeg";

const VIDEO = ["mp4", "mov", "webm", "mkv", "avi"];
const AUDIO = ["mp3", "wav", "flac", "ogg", "opus", "m4a", "aac"];

type VideoOperation = Omit<FileOperation, "kind" | "runtime">;

function video(operation: VideoOperation): FileOperation {
  return { kind: "file", runtime: "main", ...operation };
}

/** Optional start and end ("" = from the start / to the end), as FFmpeg input arguments. */
function rangeArgs(options: Options): string[] {
  const start = stringOption(options, "start").trim();
  const end = stringOption(options, "end").trim();
  const from = start ? parseTime(start) : 0;
  const to = end ? parseTime(end) : undefined;
  if (to !== undefined && to <= from) throw new OperationError("The end must come after the start.");
  return [...(from ? ["-ss", String(from)] : []), ...(to !== undefined ? ["-to", String(to)] : [])];
}

export const videoConvert = video({
  id: "video-convert",
  name: "Convert video",
  description: "MP4, MOV, WebM, MKV and AVI to MP4 (H.264), WebM (VP8), MKV or MOV.",
  category: "video",
  aliases: ["mp4 to webm", "mov to mp4", "webm to mp4", "mkv to mp4", "avi to mp4", "change video format"],
  inputs: VIDEO,
  outputs: ["mp4", "webm", "mkv", "mov"],
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "format",
      label: "Convert to",
      default: "mp4",
      choices: [
        { value: "mp4", label: "MP4 (H.264 + AAC) — plays everywhere" },
        { value: "webm", label: "WebM (VP8 + Vorbis)" },
        { value: "mkv", label: "MKV — same streams, no re-encoding (fast)" },
        { value: "mov", label: "MOV (H.264 + AAC)" },
      ],
    },
  ],
  async run([file], options, context) {
    const format = stringOption(options, "format");
    const name = `${baseName(file!.name)}.${format}`;
    const codec = format === "mkv" ? ["-map", "0", "-c", "copy"] : encoderArgs(format);
    const { outputs } = await runFfmpeg({ files: [file!], args: ([input]) => ["-i", input!, ...codec, `/out/${name}`] }, context);
    return outputs;
  },
});

export const videoCompress = video({
  id: "video-compress",
  name: "Compress video",
  description: "Make a video lighter: lower quality, lower resolution, H.264 MP4.",
  category: "video",
  aliases: ["reduce video size", "shrink video", "smaller mp4", "video for email"],
  inputs: VIDEO,
  outputs: ["mp4"],
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "crf",
      label: "Quality",
      default: "28",
      choices: [
        { value: "23", label: "High" },
        { value: "28", label: "Medium" },
        { value: "32", label: "Low" },
        { value: "36", label: "Very low" },
      ],
    },
    {
      kind: "select",
      key: "height",
      label: "Resolution",
      default: "0",
      choices: [
        { value: "0", label: "Keep" },
        { value: "1080", label: "1080p at most" },
        { value: "720", label: "720p at most" },
        { value: "480", label: "480p at most" },
      ],
    },
  ],
  async run([file], options, context) {
    const height = Number(stringOption(options, "height"));
    const scale = height ? ["-vf", `scale=-2:'min(${height},ih)'`] : [];
    const name = `${baseName(file!.name)}-compressed.mp4`;
    const args = encoderArgs("mp4", { crf: Number(stringOption(options, "crf")) });
    const { outputs } = await runFfmpeg({ files: [file!], args: ([input]) => ["-i", input!, ...scale, ...args, `/out/${name}`] }, context);
    return outputs;
  },
});

export const videoTrim = video({
  id: "video-trim",
  name: "Trim video",
  description: "Keep a part of a video: from a start time to an end time.",
  category: "video",
  aliases: ["cut video", "clip video", "shorten video", "video cutter"],
  inputs: VIDEO,
  outputs: VIDEO,
  batch: "each",
  maxFiles: 1,
  fields: [
    { kind: "text", key: "start", label: "Start", default: "0", placeholder: "0:05" },
    { kind: "text", key: "end", label: "End", default: "", placeholder: "1:30 — empty: to the end" },
    {
      kind: "select",
      key: "mode",
      label: "Cut",
      default: "fast",
      choices: [
        { value: "fast", label: "Fast — at the nearest keyframe, no re-encoding" },
        { value: "precise", label: "Precise — to the frame, re-encodes" },
      ],
    },
  ],
  async run([file], options, context) {
    const ext = extensionOf(file!.name);
    const name = `${baseName(file!.name)}-trimmed.${ext}`;
    const codec = stringOption(options, "mode") === "precise" ? encoderArgs(ext) : ["-c", "copy", "-avoid_negative_ts", "make_zero"];
    const { outputs } = await runFfmpeg({ files: [file!], args: ([input]) => [...rangeArgs(options), "-i", input!, ...codec, `/out/${name}`] }, context);
    return outputs;
  },
});

const RESOLUTIONS: Record<string, [number, number]> = {
  "1080p": [1920, 1080], "720p": [1280, 720], "480p": [854, 480], "1080x1920": [1080, 1920], "1080x1080": [1080, 1080],
};

export const videoMerge = video({
  id: "video-merge",
  name: "Merge videos",
  description: "Join several videos into one, in the order of the list.",
  category: "video",
  aliases: ["join videos", "combine videos", "concatenate videos"],
  inputs: VIDEO,
  outputs: ["mp4"],
  batch: "all",
  minFiles: 2,
  fields: [
    {
      kind: "select",
      key: "mode",
      label: "Method",
      default: "encode",
      choices: [
        { value: "encode", label: "Re-encode — works with any videos" },
        { value: "copy", label: "Copy — fast, only for videos of the same format and size" },
      ],
    },
    {
      kind: "select",
      key: "size",
      label: "Size",
      default: "1080p",
      visibleWhen: { mode: "encode" },
      choices: [
        { value: "1080p", label: "1920 × 1080" },
        { value: "720p", label: "1280 × 720" },
        { value: "480p", label: "854 × 480" },
        { value: "1080x1920", label: "1080 × 1920 (vertical)" },
        { value: "1080x1080", label: "1080 × 1080 (square)" },
      ],
    },
    { kind: "boolean", key: "audio", label: "Keep the sound", default: true, help: "Turn off if a video has no sound track." },
  ],
  async run(files, options, context) {
    const name = `${baseName(files[0]!.name)}-merged.mp4`;
    const audio = booleanOption(options, "audio");
    if (stringOption(options, "mode") === "copy") {
      const { outputs } = await runFfmpeg({
        files,
        extraFiles: (inputs) => ({ "/list.txt": inputs.map((path) => `file '${path.replaceAll("'", "'\\''")}'`).join("\n") }),
        args: () => ["-f", "concat", "-safe", "0", "-i", "/list.txt", "-c", "copy", ...(audio ? [] : ["-an"]), `/out/${name}`],
      }, context);
      return outputs;
    }
    const [width, height] = RESOLUTIONS[stringOption(options, "size")] ?? RESOLUTIONS["1080p"]!;
    const fit = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30`;
    const filters = files.map((_, index) => `[${index}:v]${fit}[v${index}]`);
    const streams = files.map((_, index) => `[v${index}]${audio ? `[${index}:a]` : ""}`).join("");
    const graph = [...filters, `${streams}concat=n=${files.length}:v=1:a=${audio ? 1 : 0}${audio ? "[v][a]" : "[v]"}`].join(";");
    const { outputs } = await runFfmpeg({
      files,
      args: (inputs) => [...inputs.flatMap((path) => ["-i", path]), "-filter_complex", graph, "-map", "[v]", ...(audio ? ["-map", "[a]"] : []), ...encoderArgs("mp4"), `/out/${name}`],
    }, context);
    return outputs;
  },
});

const ASPECTS: Record<string, number> = { "16:9": 16 / 9, "9:16": 9 / 16, "1:1": 1, "4:3": 4 / 3 };

export const videoResize = video({
  id: "video-resize",
  name: "Resize video",
  description: "Change the resolution or the aspect ratio of a video, with black bars or by cropping.",
  category: "video",
  aliases: ["change resolution", "aspect ratio", "video to vertical", "1080p", "720p", "square video", "crop video"],
  inputs: VIDEO,
  outputs: ["mp4", "webm"],
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "height",
      label: "Height",
      default: "720",
      choices: ["2160", "1440", "1080", "720", "480", "360"].map((value) => ({ value, label: `${value}p` })),
    },
    {
      kind: "select",
      key: "aspect",
      label: "Aspect ratio",
      default: "keep",
      choices: [
        { value: "keep", label: "Keep" },
        { value: "16:9", label: "16:9 (landscape)" },
        { value: "9:16", label: "9:16 (vertical)" },
        { value: "1:1", label: "1:1 (square)" },
        { value: "4:3", label: "4:3" },
      ],
    },
    {
      kind: "select",
      key: "fill",
      label: "To change the ratio",
      default: "pad",
      choices: [
        { value: "pad", label: "Add black bars" },
        { value: "crop", label: "Crop the edges" },
      ],
    },
  ],
  async run([file], options, context) {
    const height = Number(stringOption(options, "height"));
    const ratio = ASPECTS[stringOption(options, "aspect")];
    let filter = `scale=-2:${height}`;
    if (ratio) {
      const width = Math.round((height * ratio) / 2) * 2;
      filter = stringOption(options, "fill") === "crop"
        ? `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1`
        : `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
    }
    const ext = extensionOf(file!.name) === "webm" ? "webm" : "mp4";
    const name = `${baseName(file!.name)}-${height}p.${ext}`;
    const { outputs } = await runFfmpeg({ files: [file!], args: ([input]) => ["-i", input!, "-vf", filter, ...encoderArgs(ext), `/out/${name}`] }, context);
    return outputs;
  },
});

export const videoExtractAudio = video({
  id: "video-extract-audio",
  name: "Extract audio",
  description: "Save the sound track of a video as MP3, M4A, WAV, FLAC, OGG or Opus.",
  category: "video",
  aliases: ["video to mp3", "mp4 to mp3", "extract sound", "rip audio", "audio from video"],
  inputs: VIDEO,
  outputs: AUDIO,
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "format",
      label: "Format",
      default: "mp3",
      choices: [
        { value: "mp3", label: "MP3" },
        { value: "m4a", label: "M4A (AAC)" },
        { value: "wav", label: "WAV (lossless, large)" },
        { value: "flac", label: "FLAC (lossless)" },
        { value: "ogg", label: "OGG (Vorbis)" },
        { value: "opus", label: "Opus" },
      ],
    },
  ],
  async run([file], options, context) {
    const format = stringOption(options, "format");
    const name = `${baseName(file!.name)}.${format}`;
    const { outputs } = await runFfmpeg({ files: [file!], args: ([input]) => ["-i", input!, "-vn", ...audioEncoderArgs(format), `/out/${name}`] }, context);
    if (outputs.length === 0) throw new OperationError("This video has no sound track.");
    return outputs;
  },
});

/** Above this many frames, the browser would run out of memory holding them. */
const MAX_FRAMES = 300;

export const videoFrames = video({
  id: "video-frames",
  name: "Extract frames",
  description: `Save images from a video: a given number per second (${MAX_FRAMES} at most).`,
  category: "video",
  aliases: ["video to images", "video to png", "screenshots from video", "thumbnails", "frame grabber"],
  inputs: VIDEO,
  outputs: ["png", "jpg"],
  batch: "each",
  fields: [
    { kind: "number", key: "fps", label: "Images per second", default: 1, min: 0.01, max: 60, step: 0.1 },
    { kind: "text", key: "start", label: "Start", default: "", placeholder: "0:00" },
    { kind: "text", key: "end", label: "End", default: "", placeholder: "empty: to the end" },
    {
      kind: "select",
      key: "format",
      label: "Format",
      default: "jpg",
      choices: [
        { value: "jpg", label: "JPEG" },
        { value: "png", label: "PNG (lossless, large)" },
      ],
    },
  ],
  async run([file], options, context) {
    const fps = numberOption(options, "fps");
    const format = stringOption(options, "format") === "png" ? "png" : "jpg";
    const prefix = baseName(file!.name);
    const { outputs } = await runFfmpeg({
      files: [file!],
      args: ([input]) => [...rangeArgs(options), "-i", input!, "-vf", `fps=${fps}`, "-frames:v", String(MAX_FRAMES), ...(format === "jpg" ? ["-q:v", "3"] : []), `/out/${prefix}-%04d.${format}`],
    }, context);
    return outputs;
  },
});

export const videoGif = video({
  id: "video-gif",
  name: "Video to GIF",
  description: "Make an animated GIF from a part of a video, with an optimised palette.",
  category: "video",
  aliases: ["make gif", "gif maker", "mp4 to gif", "animated gif"],
  inputs: VIDEO,
  outputs: ["gif"],
  batch: "each",
  fields: [
    { kind: "text", key: "start", label: "Start", default: "0", placeholder: "0:03" },
    { kind: "number", key: "duration", label: "Duration", default: 5, min: 0.5, max: 30, step: 0.5, unit: "s" },
    { kind: "number", key: "fps", label: "Frames per second", default: 12, min: 1, max: 30 },
    { kind: "number", key: "width", label: "Width", default: 480, min: 64, max: 1280, unit: "px" },
  ],
  async run([file], options, context) {
    const start = parseTime(stringOption(options, "start") || "0");
    const duration = numberOption(options, "duration");
    const filter = `fps=${numberOption(options, "fps")},scale=${numberOption(options, "width")}:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse`;
    const name = `${baseName(file!.name)}.gif`;
    const { outputs } = await runFfmpeg({
      files: [file!],
      args: ([input]) => ["-ss", String(start), "-t", String(duration), "-i", input!, "-filter_complex", filter, "-loop", "0", `/out/${name}`],
    }, context);
    return outputs;
  },
});

export const videoSubtitles = video({
  id: "video-subtitles",
  name: "Extract subtitles",
  description: "Save a subtitle track of a video (MKV, MP4…) as SRT, WebVTT or ASS. Also converts subtitle files.",
  category: "video",
  aliases: ["subtitles", "srt", "vtt", "extract srt", "srt to vtt", "vtt to srt", "captions"],
  inputs: [...VIDEO, "srt", "vtt", "ass"],
  outputs: ["srt", "vtt", "ass"],
  batch: "each",
  fields: [
    { kind: "number", key: "track", label: "Subtitle track", default: 1, min: 1, max: 99, help: "1 = the first subtitle track." },
    {
      kind: "select",
      key: "format",
      label: "Format",
      default: "srt",
      choices: [
        { value: "srt", label: "SRT" },
        { value: "vtt", label: "WebVTT" },
        { value: "ass", label: "ASS" },
      ],
    },
  ],
  async run([file], options, context) {
    const format = stringOption(options, "format");
    const name = `${baseName(file!.name)}.${format}`;
    const track = numberOption(options, "track") - 1;
    const { outputs } = await runFfmpeg({ files: [file!], args: ([input]) => ["-i", input!, "-map", `0:s:${track}`, `/out/${name}`] }, context);
    return outputs;
  },
});

export const mediaInfo = video({
  id: "media-info",
  name: "Media information",
  description: "Duration, codecs, resolution, bitrate, tracks and tags of a video or audio file.",
  category: "video",
  aliases: ["video metadata", "codec info", "mediainfo", "ffprobe", "audio info", "bitrate"],
  inputs: [...VIDEO, ...AUDIO],
  outputs: ["txt"],
  batch: "each",
  fields: [],
  async run([file], _options, context) {
    // Without an output file, FFmpeg describes the input then exits with code 1.
    const { log } = await runFfmpeg({ files: [file!], args: ([input]) => ["-i", input!], okCodes: [0, 1] }, context);
    const report = describeInputs(log).replaceAll(/\/in0\//g, "");
    return [{ name: `${baseName(file!.name)}.info.txt`, blob: new Blob([report], { type: "text/plain" }) }];
  },
});
