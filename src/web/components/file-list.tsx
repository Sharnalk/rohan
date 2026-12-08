import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatBytes } from "../../files/detect";
import { openPdfFile, renderPage } from "../../pdf/render-page";
import { useDetected } from "../state";
import { previewKind } from "./result-preview";
import { t } from "../../i18n";

/** Past this size a PDF gets no thumbnail: pdf.js would read the whole file for one picture. */
const MAX_PDF_THUMBNAIL_BYTES = 50 * 1024 * 1024;

// PDF thumbnails are drawn one at a time: 40 dropped PDFs must not open 40 pdf.js documents at once.
let renderQueue: Promise<unknown> = Promise.resolve();
function queued<T>(task: () => Promise<T>): Promise<T> {
  const result = renderQueue.then(task, task);
  renderQueue = result.catch(() => undefined);
  return result;
}

/** A picture of the file: the image itself, or the first page of a PDF; the format otherwise. */
function Thumbnail({ file, format, className }: { file: File; format?: string; className?: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let alive = true;
    let made: string | undefined;
    setUrl(undefined);
    if (format && previewKind(`x.${format}`) === "image") {
      made = URL.createObjectURL(file);
      setUrl(made);
    } else if (format === "pdf" && file.size <= MAX_PDF_THUMBNAIL_BYTES) {
      void queued(async () => {
        if (!alive) return;
        const pdf = await openPdfFile(file);
        try {
          const { url: page } = await renderPage(pdf, 1, 160);
          if (alive) setUrl((made = page));
          else URL.revokeObjectURL(page);
        } finally {
          void pdf.loadingTask.destroy();
        }
      }).catch(() => undefined); // a damaged PDF keeps its format label; the tool says why when it runs
    }
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [file, format]);

  return (
    <span className={cn("grid shrink-0 place-items-center overflow-hidden rounded-md border bg-muted/60", className)}>
      {url ? (
        <img src={url} alt="" className="size-full object-contain" draggable={false} />
      ) : (
        <span className="font-mono text-[10px] font-medium text-muted-foreground">{format?.toUpperCase() ?? "…"}</span>
      )}
    </span>
  );
}

/**
 * The input files of a tool, with their real type and a thumbnail. With `onMove` (the order matters: merge,
 * images to PDF), they are cards to drag into place, with arrow buttons for keyboards and touch screens.
 */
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
  const [dragged, setDragged] = useState<number>();
  const [over, setOver] = useState<number>();
  if (files.length === 0) return null;

  const status = (file: File) => {
    const info = detected.get(file);
    const rejected = info && accepts && !accepts(info.format);
    return {
      format: info?.format,
      rejected,
      text: `${info ? info.format.toUpperCase() : "…"} · ${formatBytes(file.size)}${rejected ? ` · ${t("non pris en charge")}` : info?.source === "extension" ? ` · ${t("d'après le nom")}` : ""}`,
    };
  };
  const key = (file: File, index: number) => `${file.name}-${file.size}-${file.lastModified}-${index}`;

  if (onMove) {
    return (
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label={t("Fichiers, dans l'ordre")}>
        {files.map((file, index) => {
          const { format, rejected, text } = status(file);
          return (
            <li
              key={key(file, index)}
              draggable
              onDragStart={(event) => {
                setDragged(index);
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", String(index));
              }}
              onDragOver={(event) => {
                if (dragged === undefined) return;
                event.preventDefault();
                setOver(index);
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (dragged !== undefined && dragged !== index) onMove(dragged, index);
                setDragged(undefined);
                setOver(undefined);
              }}
              onDragEnd={() => {
                setDragged(undefined);
                setOver(undefined);
              }}
              className={cn(
                "group relative grid cursor-grab gap-2 rounded-lg border bg-card p-2 transition-[border-color,opacity] active:cursor-grabbing",
                dragged === index && "opacity-40",
                over === index && dragged !== index && "border-primary ring-2 ring-primary/30",
              )}
            >
              <Thumbnail file={file} format={format} className="aspect-[3/4] w-full" />
              <span className="absolute top-3 left-3 grid size-6 place-items-center rounded-full bg-background/90 font-mono text-xs font-semibold shadow-sm">
                {index + 1}
              </span>
              <Button
                variant="secondary"
                size="icon-sm"
                className="absolute top-3 right-3 shadow-sm"
                onClick={() => onRemove(index)}
                aria-label={t("Retirer {name}", { name: file.name })}
              >
                <X />
              </Button>
              <span className="min-w-0">
                <span className="block truncate text-sm" title={file.name}>{file.name}</span>
                <span className={rejected ? "caption text-destructive!" : "caption"}>{text}</span>
              </span>
              <span className="flex justify-between">
                <Button variant="ghost" size="icon-sm" disabled={index === 0} onClick={() => onMove(index, index - 1)} aria-label={t("Avancer {name}", { name: file.name })}>
                  <ChevronLeft />
                </Button>
                <Button variant="ghost" size="icon-sm" disabled={index === files.length - 1} onClick={() => onMove(index, index + 1)} aria-label={t("Reculer {name}", { name: file.name })}>
                  <ChevronRight />
                </Button>
              </span>
            </li>
          );
        })}
      </ol>
    );
  }

  return (
    <ul className="divide-y rounded-lg border bg-card" aria-label={t("Fichiers")}>
      {files.map((file, index) => {
        const { format, rejected, text } = status(file);
        return (
          <li key={key(file, index)} className="flex items-center gap-3 px-3 py-2">
            <Thumbnail file={file} format={format} className="h-12 w-10" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{file.name}</span>
              <span className={rejected ? "caption text-destructive!" : "caption"}>{text}</span>
            </span>
            <Button variant="ghost" size="icon-sm" onClick={() => onRemove(index)} aria-label={t("Retirer {name}", { name: file.name })}>
              <X />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
