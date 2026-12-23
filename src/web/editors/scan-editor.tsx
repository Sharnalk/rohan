import { LoaderCircle } from "lucide-react";
import { type KeyboardEvent, useEffect, useState } from "react";
import { type PhotoCorners, photoKey, readCorners, WHOLE_PHOTO } from "../../operations/documents/photo-scan";
import type { Corners, Point } from "../../operations/images/scan";
import { toCanvas } from "../../operations/images/transform";
import { msg, t } from "../../i18n";
import type { EditorProps } from ".";

const CORNER_NAMES = [msg("en haut à gauche"), msg("en haut à droite"), msg("en bas à droite"), msg("en bas à gauche")];
const PREVIEW_SIZE = 1200;
const KEY_STEP = 0.005;

/** Every photo with four handles to put on the corners of the sheet. */
export function ScanEditor({ files, options, setOption }: EditorProps) {
  const corners = readCorners(options);
  const setCorners = (file: File, changed: Corners) => setOption("corners", JSON.stringify({ ...corners, [photoKey(file)]: changed } satisfies PhotoCorners));
  return (
    <div className="grid gap-3 rounded-lg border bg-card p-4">
      <h2 className="caption">{t("Placez les quatre points sur les coins de la feuille")}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        {files.map((file) => <PhotoCorner key={photoKey(file)} file={file} corners={corners[photoKey(file)] ?? WHOLE_PHOTO} onChange={(changed) => setCorners(file, changed)} />)}
      </div>
    </div>
  );
}

function PhotoCorner({ file, corners, onChange }: { file: File; corners: Corners; onChange: (corners: Corners) => void }) {
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let alive = true;
    void toCanvas(file, PREVIEW_SIZE)
      .then((canvas) => alive && setUrl(canvas.toDataURL("image/webp", 0.8)))
      .catch((caught: unknown) => alive && setError(caught instanceof Error ? caught.message : String(caught)));
    return () => {
      alive = false;
    };
  }, [file]);

  const moveCorner = (index: number, [x, y]: Point) =>
    onChange(corners.map((corner, other) => (other === index ? [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))] : corner)) as Corners);
  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] ?? [0, 0];
    if (!dx && !dy) return;
    event.preventDefault();
    moveCorner(index, [corners[index]![0] + dx! * KEY_STEP, corners[index]![1] + dy! * KEY_STEP]);
  };

  if (error) return <p className="text-sm text-destructive">{t(error)}</p>;
  if (!url) return <LoaderCircle className="mx-auto my-16 animate-spin" />;
  return (
    <div dir="ltr" className="relative mx-auto h-fit w-fit select-none">
      <img src={url} alt={file.name} className="max-h-[60vh] max-w-full" draggable={false} />
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full" aria-hidden>
        <polygon points={corners.map((corner) => corner.join(",")).join(" ")} className="fill-violet-500/15 stroke-violet-500" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      {corners.map(([x, y], index) => (
        <button
          key={index}
          type="button"
          aria-label={t("Coin {name} : glissez-le, ou déplacez-le avec les flèches", { name: t(CORNER_NAMES[index]!) })}
          style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
          className="absolute size-7 -translate-1/2 cursor-grab touch-none rounded-full border-2 border-white bg-violet-600/70 shadow focus-visible:ring-4 focus-visible:ring-violet-400 focus-visible:outline-none"
          onKeyDown={(event) => onKeyDown(event, index)}
          onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
          onPointerMove={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const box = event.currentTarget.parentElement!.getBoundingClientRect();
            moveCorner(index, [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height]);
          }}
        />
      ))}
    </div>
  );
}
