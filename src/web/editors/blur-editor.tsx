import { LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { VIDEO_FORMATS } from "../../operations/media/ffmpeg";
import { extensionOf } from "../../files/detect";
import { decodeImage } from "../../operations/images/transform";
import { readZones, writeZones, type Zone } from "../../operations/zones";
import { AddZoneButton, ZonePicker } from "../components/zone-picker";
import { t } from "../../i18n";
import type { EditorProps } from ".";
import { formatTime } from "./trim-editor";

/** Draw the zones to hide on an image, or on a video paused at the right moment. */
export function BlurEditor({ files, options, setOption }: EditorProps) {
  const file = files[0]!;
  const isVideo = VIDEO_FORMATS.includes(extensionOf(file.name));
  const zones = readZones(options);
  const setZones = (changed: Zone[]) => setOption("zones", writeZones(changed));

  return (
    <div className="grid gap-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="caption">{t("Dessinez les zones à cacher")}</h2>
        <AddZoneButton onAdd={(zone) => setZones([...zones, zone])} />
      </div>
      {isVideo
        ? <VideoStage file={file} setOption={setOption}><ZonePicker zones={zones} onChange={setZones} solid={options.mode === "black"} /></VideoStage>
        : <ImageStage file={file}><ZonePicker zones={zones} onChange={setZones} solid={options.mode === "black"} /></ImageStage>}
    </div>
  );
}

function ImageStage({ file, children }: { file: File; children: React.ReactNode }) {
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let alive = true;
    // Drawn by rohan's own decoder: HEIC, TIFF or PSD do not show in an <img>.
    void decodeImage(file)
      .then((image) => {
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
        if (alive) setUrl(canvas.toDataURL("image/webp", 0.85));
      })
      .catch((caught: unknown) => alive && setError(caught instanceof Error ? caught.message : String(caught)));
    return () => {
      alive = false;
    };
  }, [file]);
  if (error) return <p className="text-sm text-destructive">{t(error)}</p>;
  if (!url) return <LoaderCircle className="mx-auto my-16 animate-spin" />;
  return (
    <div dir="ltr" className="relative mx-auto w-fit">
      <img src={url} alt={file.name} className="max-h-[70vh] max-w-full rounded-md" draggable={false} />
      {children}
    </div>
  );
}

function VideoStage({ file, setOption, children }: { file: File; setOption: EditorProps["setOption"]; children: React.ReactNode }) {
  const video = useRef<HTMLVideoElement>(null);
  const [url, setUrl] = useState<string>();
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [isReady, setIsReady] = useState(false);
  const [isUnreadable, setIsUnreadable] = useState(false);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    setIsReady(false);
    setIsUnreadable(false);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  // shortcut: no preview for the formats the browser cannot play; extract a frame with FFmpeg if people ask for it.
  if (isUnreadable) return <p className="text-sm text-destructive">{t("Ce navigateur ne sait pas afficher cette vidéo : convertissez-la d'abord en MP4.")}</p>;
  return (
    <div className="grid gap-3">
      <div dir="ltr" className="relative mx-auto w-fit">
        <video ref={video} src={url} muted playsInline className="max-h-[60vh] max-w-full rounded-md bg-black" onError={() => url && setIsUnreadable(true)}
          onLoadedMetadata={(event) => {
            setIsReady(true);
            // Screen and webcam recordings do not say how long they are: jumping far ahead makes the browser find out.
            // Otherwise, a little after the start: the very first frame is often black.
            event.currentTarget.currentTime = Number.isFinite(event.currentTarget.duration) ? 0.1 : 1e9;
          }}
          onDurationChange={(event) => {
            const { duration: length } = event.currentTarget;
            if (!Number.isFinite(length)) return;
            setDuration(length);
            event.currentTarget.currentTime = 0.1;
          }} />
        {isReady && children}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input type="range" min={0} max={duration} step={0.05} value={time} aria-label={t("Moment de la vidéo")} className="min-w-40 flex-1 accent-primary"
          onChange={(event) => {
            const moment = Number(event.target.value);
            setTime(moment);
            if (video.current) video.current.currentTime = moment;
          }} />
        <span className="caption tabular-nums">{formatTime(time)} / {formatTime(duration)}</span>
        <Button size="sm" variant="outline" onClick={() => setOption("start", formatTime(time))}>{t("Début ici")}</Button>
        <Button size="sm" variant="outline" onClick={() => setOption("end", formatTime(time))}>{t("Fin ici")}</Button>
      </div>
    </div>
  );
}
