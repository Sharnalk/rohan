import { baseName, extensionOf } from "../../files/detect";
import { type Field, type FileOperation, OperationError, stringOption } from "../types";
import { AUDIO_FORMATS, audioEncoderArgs, parseTime, runFfmpeg } from "./ffmpeg";

const WRITABLE = ["mp3", "m4a", "wav", "flac", "ogg", "opus", "aiff", "wma", "ac3", "mp2", "au"];

const formatField = (fallback: string): Field => ({
  kind: "select",
  key: "format",
  label: "Format",
  default: fallback,
  choices: [
    ...(fallback === "same" ? [{ value: "same", label: "Comme l'original" }] : []),
    { value: "mp3", label: "MP3" },
    { value: "m4a", label: "M4A (AAC)" },
    { value: "ogg", label: "OGG (Vorbis)" },
    { value: "opus", label: "Opus" },
    { value: "flac", label: "FLAC (sans perte)" },
    { value: "wav", label: "WAV (sans perte, volumineux)" },
    { value: "aiff", label: "AIFF (Mac, sans perte)" },
    { value: "wma", label: "WMA (Windows Media)" },
    { value: "ac3", label: "AC-3 (Dolby Digital, DVD)" },
    { value: "mp2", label: "MP2 (radio, télévision)" },
    { value: "au", label: "AU (Unix, Sun)" },
  ],
});

const bitrateField: Field = {
  kind: "select",
  key: "bitrate",
  label: "Débit",
  default: "192k",
  choices: ["64k", "96k", "128k", "192k", "256k", "320k"].map((value) => ({ value, label: `${value.replace("k", "")} kbit/s` })),
  help: "Plus bas = fichier plus léger. Ignoré pour les formats sans perte.",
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
  name: "Convertir un fichier audio",
  description: "MP3, WAV, FLAC, OGG, Opus, M4A, AAC et formats anciens (WMA, AIFF, AMR, AC-3, AU, VOC, APE…), avec le débit de votre choix.",
  aliases: ["wav to mp3", "flac to mp3", "m4a to mp3", "mp3 to wav", "compress audio", "change bitrate", "audio bitrate", "ogg", "wma to mp3", "amr to mp3", "aiff to mp3", "old audio format"],
  inputs: AUDIO_FORMATS,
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
  name: "Couper un fichier audio",
  description: "Garder une partie d'un fichier audio, entre deux moments. Affiche la forme d'onde.",
  aliases: ["cut audio", "cut mp3", "ringtone", "shorten audio", "audio cutter"],
  inputs: AUDIO_FORMATS,
  outputs: WRITABLE,
  batch: "each",
  maxFiles: 1,
  fields: [
    { kind: "text", key: "start", label: "Début", default: "0", placeholder: "0:05" },
    { kind: "text", key: "end", label: "Fin", default: "", placeholder: "1:30 — vide : jusqu'à la fin" },
    { kind: "number", key: "fade", label: "Fondu en entrée et en sortie", default: 0, min: 0, max: 10, step: 0.5, unit: "s" },
  ],
  async run([file], options, context) {
    const start = parseTime(stringOption(options, "start") || "0");
    const endText = stringOption(options, "end").trim();
    const end = endText ? parseTime(endText) : undefined;
    if (end !== undefined && end <= start) throw new OperationError("La fin doit venir après le début.");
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
  name: "Fusionner des fichiers audio",
  description: "Assembler plusieurs fichiers audio en un seul, dans l'ordre de la liste.",
  aliases: ["join mp3", "combine audio", "concatenate audio"],
  inputs: AUDIO_FORMATS,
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
  name: "Normaliser le volume",
  description: "Égaliser le volume sonore d'un fichier (EBU R128), pour les podcasts et la musique.",
  aliases: ["loudness", "volume", "louder", "normalise", "loudnorm", "lufs"],
  inputs: AUDIO_FORMATS,
  outputs: WRITABLE,
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "target",
      label: "Volume cible",
      default: "-16",
      choices: [
        { value: "-14", label: "-14 LUFS (musique en streaming)" },
        { value: "-16", label: "-16 LUFS (podcasts)" },
        { value: "-23", label: "-23 LUFS (radio, télévision)" },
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
