import { Plus, X } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Zone } from "../../operations/zones";
import { t } from "../../i18n";
import { zoneStyle } from "./pdf-page-view";

/** Smaller than this, a drag was a click. */
const MIN_SIZE = 0.004;
const KEY_STEP = 0.01;

/** The zones look like the result: hidden in black, blurred, or kept while the rest goes dark. */
const LOOKS = {
  black: "bg-black/80",
  blur: "bg-violet-500/25 backdrop-blur-sm",
  crop: "shadow-[0_0_0_9999px_rgb(0_0_0/55%)]",
};

const clamp = (value: number, max = 1) => Math.min(max, Math.max(0, value));

/**
 * Lies over a picture: drag to draw a rectangle, the cross removes it. With the keyboard, a zone moves with the
 * arrows, resizes with Shift + arrows, and Delete removes it.
 */
export function ZonePicker({ zones, onChange, look }: { zones: Zone[]; onChange: (zones: Zone[]) => void; look: keyof typeof LOOKS }) {
  const [drawn, setDrawn] = useState<Zone>();
  const start = useRef<[number, number]>(undefined);

  const pointIn = (event: PointerEvent<HTMLDivElement>): [number, number] => {
    const box = event.currentTarget.getBoundingClientRect();
    return [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)];
  };

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const zone = zones[index]!;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      return onChange(zones.filter((_, other) => other !== index));
    }
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] ?? [0, 0];
    if (!dx && !dy) return;
    event.preventDefault();
    const changed = event.shiftKey
      ? { ...zone, width: Math.max(KEY_STEP, clamp(zone.width + dx! * KEY_STEP, 1 - zone.x)), height: Math.max(KEY_STEP, clamp(zone.height + dy! * KEY_STEP, 1 - zone.y)) }
      : { ...zone, x: clamp(zone.x + dx! * KEY_STEP, 1 - zone.width), y: clamp(zone.y + dy! * KEY_STEP, 1 - zone.height) };
    onChange(zones.map((other, position) => (position === index ? changed : other)));
  };

  return (
    <div
      className={cn("absolute inset-0 cursor-crosshair touch-none", look === "crop" && "overflow-hidden rounded-md")}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = pointIn(event);
      }}
      onPointerMove={(event) => {
        if (!start.current) return;
        const [x, y] = pointIn(event);
        const [fromX, fromY] = start.current;
        setDrawn({ x: Math.min(x, fromX), y: Math.min(y, fromY), width: Math.abs(x - fromX), height: Math.abs(y - fromY) });
      }}
      onPointerUp={() => {
        if (drawn && drawn.width > MIN_SIZE && drawn.height > MIN_SIZE) onChange([...zones, drawn]);
        start.current = undefined;
        setDrawn(undefined);
      }}
      onPointerCancel={() => {
        start.current = undefined;
        setDrawn(undefined);
      }}
    >
      {zones.map((zone, index) => (
        <div
          key={index}
          tabIndex={0}
          role="group"
          aria-label={t("Zone {number} : flèches pour déplacer, Maj + flèches pour agrandir, Suppr pour retirer", { number: index + 1 })}
          onKeyDown={(event) => onKeyDown(event, index)}
          className={cn("absolute outline-2 outline-violet-500 focus-visible:outline-4", LOOKS[look])}
          style={zoneStyle(zone)}
        >
          <button
            type="button"
            aria-label={t("Retirer la zone {number}", { number: index + 1 })}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onChange(zones.filter((_, other) => other !== index))}
            className={cn("absolute grid size-5 cursor-pointer place-items-center rounded-full bg-violet-600 text-white", look === "crop" ? "top-1 right-1" : "-top-2.5 -right-2.5")}
          >
            <X className="size-3" />
          </button>
        </div>
      ))}
      {drawn && <div className="absolute border-2 border-dashed border-violet-600 bg-violet-500/20" style={zoneStyle(drawn)} />}
    </div>
  );
}

/** For people who cannot drag: puts a zone in the middle, to be moved with the arrows. */
export function AddZoneButton({ onAdd }: { onAdd: (zone: Zone) => void }) {
  return (
    <Button size="sm" variant="outline" onClick={() => onAdd({ x: 0.35, y: 0.45, width: 0.3, height: 0.1 })}>
      <Plus /> {t("Ajouter une zone")}
    </Button>
  );
}
