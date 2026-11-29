import { ChevronDown, ChevronUp, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "../../files/detect";
import { useDetected } from "../state";

/** The input files of a tool, with their real type. `onMove` enables reordering (merge order). */
export function FileList({
  files,
  onRemove,
  onMove,
  accepts,
}: {
  files: File[];
  onRemove: (index: number) => void;
  onMove?: (from: number, to: number) => void;
  /** Formats the tool takes: other files are flagged. */
  accepts?: (format: string) => boolean;
}) {
  const detected = useDetected(files);
  if (files.length === 0) return null;

  return (
    <ul className="divide-y rounded-lg border bg-card" aria-label="Input files">
      {files.map((file, index) => {
        const info = detected.get(file);
        const rejected = info && accepts && !accepts(info.format);
        return (
          <li key={`${file.name}-${file.size}-${file.lastModified}-${index}`} className="flex items-center gap-3 px-3 py-2">
            {onMove && <span className="caption w-5 text-right tabular-nums">{index + 1}</span>}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{file.name}</span>
              <span className={rejected ? "caption text-destructive!" : "caption"}>
                {info ? info.format.toUpperCase() : "…"} · {formatBytes(file.size)}
                {rejected && " · not supported by this tool"}
                {info?.source === "extension" && !rejected && " · from name"}
              </span>
            </span>
            {onMove && (
              <span className="flex">
                <Button variant="ghost" size="icon-sm" disabled={index === 0} onClick={() => onMove(index, index - 1)} aria-label={`Move ${file.name} up`}>
                  <ChevronUp />
                </Button>
                <Button variant="ghost" size="icon-sm" disabled={index === files.length - 1} onClick={() => onMove(index, index + 1)} aria-label={`Move ${file.name} down`}>
                  <ChevronDown />
                </Button>
              </span>
            )}
            <Button variant="ghost" size="icon-sm" onClick={() => onRemove(index)} aria-label={`Remove ${file.name}`}>
              <X />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
