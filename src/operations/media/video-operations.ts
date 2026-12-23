import { baseName, extensionOf } from "../../files/detect";
import { booleanOption, type FileOperation, numberOption, OperationError, type Options, stringOption } from "../types";
import { readZones, type Zone } from "../zones";
import { AUDIO_FORMATS, audioEncoderArgs, describeInputs, encoderArgs, parseTime, runFfmpeg, VIDEO_FORMATS } from "./ffmpeg";

const WRITABLE = ["mp4", "mov", "webm", "mkv", "avi", "wmv", "flv", "3gp", "mpg", "ts", "ogv"];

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
  if (to !== undefined && to <= from) throw new OperationError("La fin doit venir après le début.");
  return [...(from ? ["-ss", String(from)] : []), ...(to !== undefined ? ["-to", String(to)] : [])];
}

export const videoConvert = video({
  id: "video-convert",
  name: "Convertir une vidéo",
  description: "MP4, MOV, WebM, MKV, AVI et formats anciens (WMV, FLV, 3GP, MPEG, VOB, MTS, RealMedia…) vers le format de votre choix.",
  category: "video",
  aliases: ["mp4 to webm", "mov to mp4", "webm to mp4", "mkv to mp4", "avi to mp4", "change video format", "wmv to mp4", "flv to mp4", "3gp to mp4", "vob to mp4", "mts to mp4", "mpeg to mp4", "old video format", "camescope", "dvd"],
  inputs: VIDEO_FORMATS,
  outputs: WRITABLE,
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "format",
      label: "Convertir en",
      default: "mp4",
      choices: [
        { value: "mp4", label: "MP4 (H.264 + AAC) — lisible partout" },
        { value: "webm", label: "WebM (VP8 + Vorbis)" },
        { value: "mkv", label: "MKV — mêmes flux, sans réencodage (rapide)" },
        { value: "mov", label: "MOV (H.264 + AAC)" },
        { value: "avi", label: "AVI (MPEG-4 + MP3) — anciens lecteurs" },
        { value: "wmv", label: "WMV (Windows Media)" },
        { value: "mpg", label: "MPEG-2 (.mpg) — DVD, anciens lecteurs" },
        { value: "3gp", label: "3GP — anciens téléphones" },
        { value: "flv", label: "FLV (Flash)" },
        { value: "ts", label: "MPEG-TS (.ts) — télévision" },
        { value: "ogv", label: "OGV (Theora)" },
      ],
    },
  ],
  async run([file], options, context) {
    const format = stringOption(options, "format");
    const name = `${baseName(file!.name)}.${format}`;
    // The encoders need even dimensions, which old formats and screen captures do not always have.
    const evenSize = ["-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2"];
    const codec = format === "mkv" ? ["-map", "0", "-c", "copy"] : [...evenSize, ...encoderArgs(format)];
    const { outputs } = await runFfmpeg({ files: [file!], args: ([input]) => ["-i", input!, ...codec, `/out/${name}`] }, context);
    return outputs;
  },
});

export const videoCompress = video({
  id: "video-compress",
  name: "Compresser une vidéo",
  description: "Alléger une vidéo : qualité ou résolution réduite, en MP4 H.264.",
  category: "video",
  aliases: ["reduce video size", "shrink video", "smaller mp4", "video for email"],
  inputs: VIDEO_FORMATS,
  outputs: ["mp4"],
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "crf",
      label: "Qualité",
      default: "28",
      choices: [
        { value: "23", label: "Haute" },
        { value: "28", label: "Moyenne" },
        { value: "32", label: "Basse" },
        { value: "36", label: "Très basse" },
      ],
    },
    {
      kind: "select",
      key: "height",
      label: "Résolution",
      default: "0",
      choices: [
        { value: "0", label: "Garder" },
        { value: "1080", label: "1080p maximum" },
        { value: "720", label: "720p maximum" },
        { value: "480", label: "480p maximum" },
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

export const videoBlur = video({
  id: "video-blur",
  name: "Flouter une zone de vidéo",
  description: "Cacher un visage, une plaque ou un écran qui reste au même endroit : flou ou rectangle noir, sur toute la vidéo ou un passage.",
  category: "video",
  aliases: ["blur video", "blur face video", "censor video", "flouter visage vidéo", "masquer zone vidéo", "hide logo"],
  inputs: VIDEO_FORMATS,
  outputs: ["mp4"],
  batch: "each",
  maxFiles: 1,
  needsEditor: true,
  fields: [
    {
      kind: "select",
      key: "mode",
      label: "Effet",
      default: "blur",
      choices: [
        { value: "blur", label: "Flou" },
        { value: "black", label: "Rectangle noir" },
      ],
      help: "La zone ne suit pas le mouvement : prenez-la assez grande, ou limitez-la à un passage.",
    },
    { kind: "text", key: "start", label: "Début", default: "", placeholder: "0:00", help: "Vide : depuis le début." },
    { kind: "text", key: "end", label: "Fin", default: "", placeholder: "1:30", help: "Vide : jusqu'à la fin." },
  ],
  validate(_files, options) {
    if (readZones(options).length === 0) return "Dessinez au moins une zone à cacher.";
  },
  async run([file], options, context) {
    const start = stringOption(options, "start").trim();
    const end = stringOption(options, "end").trim();
    const from = start ? parseTime(start) : 0;
    const to = end ? parseTime(end) : Infinity;
    if (to <= from) throw new OperationError("La fin doit venir après le début.");
    const when = start || end ? `:enable='${to === Infinity ? `gte(t,${from})` : `between(t,${from},${to})`}'` : "";
    const name = `${baseName(file!.name)}-floute.mp4`;
    const filter = hideFilter(readZones(options), stringOption(options, "mode") === "black", when);
    const { outputs } = await runFfmpeg({
      files: [file!],
      args: ([input]) => ["-i", input!, "-filter_complex", filter, "-map", "[out]", "-map", "0:a?", ...encoderArgs("mp4"), `/out/${name}`],
    }, context);
    return outputs;
  },
});

/** One FFmpeg filter per zone, each on the result of the previous one. Sizes are even: H.264 needs it. */
export function hideFilter(zones: Zone[], isBlack: boolean, when: string): string {
  const even = (size: string, fraction: number) => `trunc(${size}*${fraction.toFixed(5)}/2)*2`;
  const steps = zones.map((zone, index) => {
    const [input, output] = [`[v${index}]`, `[v${index + 1}]`];
    if (isBlack) {
      return `${input}drawbox=x=iw*${zone.x.toFixed(5)}:y=ih*${zone.y.toFixed(5)}:w=iw*${zone.width.toFixed(5)}:h=ih*${zone.height.toFixed(5)}:color=black:t=fill${when}${output}`;
    }
    const crop = `crop=w='max(8,${even("iw", zone.width)})':h='max(8,${even("ih", zone.height)})':x='${even("iw", zone.x)}':y='${even("ih", zone.y)}'`;
    const blur = "boxblur=luma_radius='min(w,h)/4':luma_power=3:chroma_radius='min(cw,ch)/4':chroma_power=3";
    return `${input}split[a${index}][b${index}];[b${index}]${crop},${blur}[c${index}];[a${index}][c${index}]overlay=x='${even("W", zone.x)}':y='${even("H", zone.y)}'${when}${output}`;
  });
  return `[0:v]scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p[v0];${steps.join(";")};[v${zones.length}]null[out]`;
}

export const videoTrim = video({
  id: "video-trim",
  name: "Couper une vidéo",
  description: "Garder une partie d'une vidéo, entre un début et une fin.",
  category: "video",
  aliases: ["cut video", "clip video", "shorten video", "video cutter"],
  inputs: VIDEO_FORMATS,
  outputs: WRITABLE,
  batch: "each",
  maxFiles: 1,
  fields: [
    { kind: "text", key: "start", label: "Début", default: "0", placeholder: "0:05" },
    { kind: "text", key: "end", label: "Fin", default: "", placeholder: "1:30 — vide : jusqu'à la fin" },
    {
      kind: "select",
      key: "mode",
      label: "Découpe",
      default: "fast",
      choices: [
        { value: "fast", label: "Rapide — à l'image clé la plus proche, sans réencodage" },
        { value: "precise", label: "Précise — à l'image près, réencode" },
      ],
    },
  ],
  async run([file], options, context) {
    // MKV holds the streams of the formats FFmpeg reads but cannot write (RealMedia…).
    const source = extensionOf(file!.name);
    const ext = WRITABLE.includes(source) ? source : "mkv";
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
  name: "Fusionner des vidéos",
  description: "Assembler plusieurs vidéos en une seule, dans l'ordre de la liste.",
  category: "video",
  aliases: ["join videos", "combine videos", "concatenate videos"],
  inputs: VIDEO_FORMATS,
  outputs: ["mp4"],
  batch: "all",
  minFiles: 2,
  fields: [
    {
      kind: "select",
      key: "mode",
      label: "Méthode",
      default: "encode",
      choices: [
        { value: "encode", label: "Réencoder — marche avec toutes les vidéos" },
        { value: "copy", label: "Copier — rapide, seulement pour des vidéos de même format et taille" },
      ],
    },
    {
      kind: "select",
      key: "size",
      label: "Taille",
      default: "1080p",
      visibleWhen: { mode: "encode" },
      choices: [
        { value: "1080p", label: "1920 × 1080" },
        { value: "720p", label: "1280 × 720" },
        { value: "480p", label: "854 × 480" },
        { value: "1080x1920", label: "1080 × 1920 (vertical)" },
        { value: "1080x1080", label: "1080 × 1080 (carré)" },
      ],
    },
    { kind: "boolean", key: "audio", label: "Garder le son", default: true, help: "À désactiver si une vidéo n'a pas de piste audio." },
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
  name: "Redimensionner une vidéo",
  description: "Changer la résolution ou le format d'image d'une vidéo, avec des bandes noires ou en recadrant.",
  category: "video",
  aliases: ["changer la résolution", "vidéo verticale", "change resolution", "aspect ratio", "video to vertical", "1080p", "720p", "square video", "crop video"],
  inputs: VIDEO_FORMATS,
  outputs: ["mp4", "webm"],
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "height",
      label: "Hauteur",
      default: "720",
      choices: ["2160", "1440", "1080", "720", "480", "360"].map((value) => ({ value, label: `${value}p` })),
    },
    {
      kind: "select",
      key: "aspect",
      label: "Format d'image",
      default: "keep",
      choices: [
        { value: "keep", label: "Garder" },
        { value: "16:9", label: "16:9 (paysage)" },
        { value: "9:16", label: "9:16 (vertical)" },
        { value: "1:1", label: "1:1 (carré)" },
        { value: "4:3", label: "4:3" },
      ],
    },
    {
      kind: "select",
      key: "fill",
      label: "Pour changer de format",
      default: "pad",
      choices: [
        { value: "pad", label: "Ajouter des bandes noires" },
        { value: "crop", label: "Rogner les bords" },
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
  name: "Extraire l'audio",
  description: "Enregistrer la bande son d'une vidéo en MP3, M4A, WAV, FLAC, OGG ou Opus.",
  category: "video",
  aliases: ["video to mp3", "mp4 to mp3", "extract sound", "rip audio", "audio from video"],
  inputs: VIDEO_FORMATS,
  outputs: ["mp3", "m4a", "wav", "flac", "ogg", "opus"],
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
        { value: "wav", label: "WAV (sans perte, volumineux)" },
        { value: "flac", label: "FLAC (sans perte)" },
        { value: "ogg", label: "OGG (Vorbis)" },
        { value: "opus", label: "Opus" },
      ],
    },
  ],
  async run([file], options, context) {
    const format = stringOption(options, "format");
    const name = `${baseName(file!.name)}.${format}`;
    const { outputs } = await runFfmpeg({ files: [file!], args: ([input]) => ["-i", input!, "-vn", ...audioEncoderArgs(format), `/out/${name}`] }, context);
    if (outputs.length === 0) throw new OperationError("Cette vidéo n'a pas de piste audio.");
    return outputs;
  },
});

/** Above this many frames, the browser would run out of memory holding them. */
const MAX_FRAMES = 300;

export const videoFrames = video({
  id: "video-frames",
  name: "Extraire des images",
  description: `Enregistrer des images d'une vidéo : un nombre par seconde au choix (${MAX_FRAMES} au maximum).`,
  category: "video",
  aliases: ["video to images", "video to png", "screenshots from video", "thumbnails", "frame grabber"],
  inputs: VIDEO_FORMATS,
  outputs: ["png", "jpg"],
  batch: "each",
  fields: [
    { kind: "number", key: "fps", label: "Images par seconde", default: 1, min: 0.01, max: 60, step: 0.1 },
    { kind: "text", key: "start", label: "Début", default: "", placeholder: "0:00" },
    { kind: "text", key: "end", label: "Fin", default: "", placeholder: "vide : jusqu'à la fin" },
    {
      kind: "select",
      key: "format",
      label: "Format",
      default: "jpg",
      choices: [
        { value: "jpg", label: "JPEG" },
        { value: "png", label: "PNG (sans perte, volumineux)" },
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
  name: "Vidéo en GIF",
  description: "Créer un GIF animé à partir d'un extrait de vidéo, avec une palette optimisée.",
  category: "video",
  aliases: ["make gif", "gif maker", "mp4 to gif", "animated gif"],
  inputs: VIDEO_FORMATS,
  outputs: ["gif"],
  batch: "each",
  fields: [
    { kind: "text", key: "start", label: "Début", default: "0", placeholder: "0:03" },
    { kind: "number", key: "duration", label: "Durée", default: 5, min: 0.5, max: 30, step: 0.5, unit: "s" },
    { kind: "number", key: "fps", label: "Images par seconde", default: 12, min: 1, max: 30 },
    { kind: "number", key: "width", label: "Largeur", default: 480, min: 64, max: 1280, unit: "px" },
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
  name: "Extraire les sous-titres",
  description: "Enregistrer une piste de sous-titres d'une vidéo (MKV, MP4…) en SRT, WebVTT ou ASS. Convertit aussi les fichiers de sous-titres.",
  category: "video",
  aliases: ["subtitles", "srt", "vtt", "extract srt", "srt to vtt", "vtt to srt", "captions"],
  inputs: [...VIDEO_FORMATS, "srt", "vtt", "ass"],
  outputs: ["srt", "vtt", "ass"],
  batch: "each",
  fields: [
    { kind: "number", key: "track", label: "Piste de sous-titres", default: 1, min: 1, max: 99, help: "1 = la première piste de sous-titres." },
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
  name: "Informations du média",
  description: "Durée, codecs, résolution, débit, pistes et tags d'un fichier vidéo ou audio.",
  category: "video",
  aliases: ["video metadata", "codec info", "mediainfo", "ffprobe", "audio info", "bitrate"],
  inputs: [...VIDEO_FORMATS, ...AUDIO_FORMATS],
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
