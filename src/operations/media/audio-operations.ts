import { baseName, extensionOf } from "../../files/detect";
import { type Field, type FileOperation, OperationError, stringOption } from "../types";
import { audioEncoderArgs, parseTime, runFfmpeg } from "./ffmpeg";

const AUDIO = ["mp3", "wav", "flac", "ogg", "opus", "m4a", "aac"];
const WRITABLE = ["mp3", "m4a", "wav", "flac", "ogg", "opus"];

const formatField = (fallback: string): Field => ({
  kind: "select",
  key: "format",
  label: "Format",
  default: fallback,
  choices: [
    ...(fallback === "same" ? [{ value: "same", label: "Same as the original" }] : []),
    { value: "mp3", label: "MP3" },
    { value: "m4a", label: "M4A (AAC)" },
    { value: "ogg", label: "OGG (Vorbis)" },
    { value: "opus", label: "Opus" },
    { value: "flac", label: "FLAC (lossless)" },
    { value: "wav", label: "WAV (lossless, large)" },
  ],
});

const bitrateField: Field = {
  kind: "select",
  key: "bitrate",
  label: "Bitrate",
  default: "192k",
  choices: ["64k", "96k", "128k", "192k", "256k", "320k"].map((value) => ({ value, label: `${value.replace("k", "")} kbit/s` })),
  help: "Lower = smaller file. Ignored for WAV and FLAC.",
};

/** "same" → the input extension when FFmpeg can write it, MP3 otherwise. */
function outputFormat(chosen: string, file: File): string {
  if (chosen !== "same") return chosen;
  const ext = extensionOf(file.name);
  return WRITABLE.includes(ext) ? ext : ext === "aac" ? "m4a" : "mp3";
}

type AudioOperation = Omit<FileOperation, "kind" | "runtime" | "category">;

function audio(operation: AudioOperation): FileOperation {
  return { kind: "file", runtime: "main", category: "audio", ...operation };
}

export const audioConvert = audio({
  id: "audio-convert",
  name: "Convert audio",
  description: "MP3, WAV, FLAC, OGG, Opus, M4A and AAC to any of them, with the bitrate you choose.",
  aliases: ["wav to mp3", "flac to mp3", "m4a to mp3", "mp3 to wav", "compress audio", "change bitrate", "audio bitrate", "ogg"],
  inputs: AUDIO,
  outputs: WRITABLE,
  batch: "each",
  fields: [formatField("mp3"), bitrateField],
  async run([file], options, context) {
    const format = outputFormat(stringOption(options, "format"), file!);
    const name = `${baseName(file!.name)}.${format}`;
    const args = audioEncoderArgs(format, stringOption(options, "bitrate"));
    const { outputs } = await runFfmpeg({ files: [file!], args: ([input]) => ["-i", input!, "-vn", ...args, `/out/${name}`] }, context);
    return outputs;
  },
});

export const audioTrim = audio({
  id: "audio-trim",
  name: "Trim audio",
  description: "Keep a part of a sound file, between two times. Shows the waveform.",
  aliases: ["cut audio", "cut mp3", "ringtone", "shorten audio", "audio cutter"],
  inputs: AUDIO,
  outputs: WRITABLE,
  batch: "each",
  maxFiles: 1,
  fields: [
    { kind: "text", key: "start", label: "Start", default: "0", placeholder: "0:05" },
    { kind: "text", key: "end", label: "End", default: "", placeholder: "1:30 — empty: to the end" },
    { kind: "number", key: "fade", label: "Fade in and out", default: 0, min: 0, max: 10, step: 0.5, unit: "s" },
  ],
  async run([file], options, context) {
    const start = parseTime(stringOption(options, "start") || "0");
    const endText = stringOption(options, "end").trim();
    const end = endText ? parseTime(endText) : undefined;
    if (end !== undefined && end <= start) throw new OperationError("The end must come after the start.");
    const fade = Number(options.fade) || 0;
    const filters = fade && end !== undefined ? ["-af", `afade=t=in:d=${fade},afade=t=out:st=${end - start - fade}:d=${fade}`] : fade ? ["-af", `afade=t=in:d=${fade}`] : [];
    const format = outputFormat("same", file!);
    const name = `${baseName(file!.name)}-trimmed.${format}`;
    const { outputs } = await runFfmpeg({
      files: [file!],
      args: ([input]) => ["-ss", String(start), ...(end !== undefined ? ["-to", String(end)] : []), "-i", input!, "-vn", ...filters, ...audioEncoderArgs(format), `/out/${name}`],
    }, context);
    return outputs;
  },
});

export const audioMerge = audio({
  id: "audio-merge",
  name: "Merge audio",
  description: "Join several sound files into one, in the order of the list.",
  aliases: ["join mp3", "combine audio", "concatenate audio"],
  inputs: AUDIO,
  outputs: WRITABLE,
  batch: "all",
  minFiles: 2,
  fields: [formatField("mp3"), bitrateField],
  async run(files, options, context) {
    const format = stringOption(options, "format");
    const name = `${baseName(files[0]!.name)}-merged.${format}`;
    const graph = `${files.map((_, index) => `[${index}:a]`).join("")}concat=n=${files.length}:v=0:a=1[a]`;
    const { outputs } = await runFfmpeg({
      files,
      args: (inputs) => [...inputs.flatMap((path) => ["-i", path]), "-filter_complex", graph, "-map", "[a]", ...audioEncoderArgs(format, stringOption(options, "bitrate")), `/out/${name}`],
    }, context);
    return outputs;
  },
});

export const audioNormalize = audio({
  id: "audio-normalize",
  name: "Normalize volume",
  description: "Even out the loudness of a sound file (EBU R128), for podcasts and music.",
  aliases: ["loudness", "volume", "louder", "normalise", "loudnorm", "lufs"],
  inputs: AUDIO,
  outputs: WRITABLE,
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "target",
      label: "Target loudness",
      default: "-16",
      choices: [
        { value: "-14", label: "-14 LUFS (streaming music)" },
        { value: "-16", label: "-16 LUFS (podcasts)" },
        { value: "-23", label: "-23 LUFS (broadcast)" },
      ],
    },
    formatField("same"),
  ],
  async run([file], options, context) {
    const format = outputFormat(stringOption(options, "format"), file!);
    const name = `${baseName(file!.name)}-normalized.${format}`;
    const filter = `loudnorm=I=${Number(stringOption(options, "target"))}:TP=-1.5:LRA=11`;
    const { outputs } = await runFfmpeg({
      files: [file!],
      // loudnorm works at 192 kHz internally: bring the output back to a standard rate.
      args: ([input]) => ["-i", input!, "-vn", "-af", filter, "-ar", "48000", ...audioEncoderArgs(format), `/out/${name}`],
    }, context);
    return outputs;
  },
});
