import { Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { extensionOf } from "../../files/detect";
import { stringOption } from "../../operations/types";
import { parseTime } from "../../operations/media/ffmpeg";
import type { EditorProps } from ".";
import { t } from "../../i18n";

const AUDIO = new Set(["mp3", "wav", "flac", "ogg", "opus", "m4a", "aac"]);
/** decodeAudioData holds the whole sound uncompressed: no waveform for very large files. */
const MAX_WAVEFORM_BYTES = 80 * 1024 * 1024;

export function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${minutes}:${rest.toFixed(1).padStart(4, "0")}`;
}

function safeTime(text: string, fallback: number): number {
  try {
    return text.trim() ? parseTime(text) : fallback;
  } catch {
    return fallback;
  }
}

/** Plays the file, sets start and end from the playhead, previews the selection. Audio files get a waveform. */
export function TrimEditor({ files, options, setOption }: EditorProps) {
  const file = files[0]!;
  const isAudio = AUDIO.has(extensionOf(file.name));
  const media = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [url, setUrl] = useState<string>();
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [peaks, setPeaks] = useState<number[]>();
  const start = safeTime(stringOption(options, "start"), 0);
  const end = safeTime(stringOption(options, "end"), duration);

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  useEffect(() => {
    if (!isAudio || file.size > MAX_WAVEFORM_BYTES) return setPeaks(undefined);
    let alive = true;
    const context = new AudioContext();
    void file
      .arrayBuffer()
      .then((data) => context.decodeAudioData(data))
      .then((buffer) => {
        const channel = buffer.getChannelData(0);
        const bars = 240;
        const size = Math.floor(channel.length / bars);
        const values = Array.from({ length: bars }, (_, bar) => {
          let peak = 0;
          for (let index = bar * size; index < (bar + 1) * size; index += 16) peak = Math.max(peak, Math.abs(channel[index]!));
          return peak;
        });
        if (alive) setPeaks(values);
      })
      .catch(() => alive && setPeaks(undefined))
      .finally(() => void context.close());
    return () => {
      alive = false;
    };
  }, [file, isAudio]);

  // Preview: stop at the end of the selection.
  useEffect(() => {
    const element = media.current;
    if (element && end > 0 && time >= end && !element.paused) element.pause();
  }, [time, end]);

  const seek = (seconds: number) => {
    if (media.current) media.current.currentTime = seconds;
  };

  const common = {
    ref: media,
    src: url,
    controls: true,
    onLoadedMetadata: () => setDuration(media.current?.duration ?? 0),
    onTimeUpdate: () => setTime(media.current?.currentTime ?? 0),
  };

  return (
    <div className="grid gap-3 rounded-lg border bg-card p-4">
      {isAudio ? <audio {...common} className="w-full" /> : <video {...common} className="max-h-[360px] w-full rounded-md bg-black" />}

      {peaks && duration > 0 && (
        <div
          className="relative flex h-20 cursor-pointer items-center gap-px overflow-hidden rounded-md bg-muted px-1"
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            seek(((event.clientX - box.left) / box.width) * duration);
          }}
          aria-label={t("Forme d'onde : cliquez pour déplacer la tête de lecture")}
          role="presentation"
        >
          <div className="absolute inset-y-0 bg-primary/15" style={{ left: `${(start / duration) * 100}%`, width: `${((end - start) / duration) * 100}%` }} />
          {peaks.map((peak, index) => (
            <span key={index} className="relative flex-1 rounded-full bg-foreground/45" style={{ height: `${Math.max(4, peak * 100)}%` }} />
          ))}
          <div className="absolute inset-y-0 w-px bg-primary" style={{ left: `${(time / duration) * 100}%` }} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="caption mr-2 tabular-nums">
          {formatTime(time)} / {formatTime(duration)}
        </span>
        <Button size="sm" variant="outline" onClick={() => setOption("start", formatTime(time))}>{t("Début ici")}</Button>
        <Button size="sm" variant="outline" onClick={() => setOption("end", formatTime(time))}>{t("Fin ici")}</Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            seek(start);
            void media.current?.play();
          }}
        >
          <Play /> {t("Écouter la sélection")}
        </Button>
        <span className="caption ml-auto tabular-nums">
          {t("Garde {start} → {end} ({seconds} s)", { start: formatTime(start), end: formatTime(end), seconds: Math.max(0, end - start).toFixed(1) })}
        </span>
      </div>
    </div>
  );
}
