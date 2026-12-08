import { ChevronLeft, ChevronRight, RotateCw, Trash, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { openPdfFile, renderPage } from "../../pdf/render-page";
import type { EditorProps } from ".";
import { t } from "../../i18n";

interface PageItem {
  page: number; // 1-based, in the original PDF
  rotation: number;
  deleted: boolean;
}

/** shortcut: thumbnails are drawn for the first pages only; past this, pages are still listed, without a picture. */
const MAX_THUMBNAILS = 150;

/** Thumbnails of the pages: drag to reorder, rotate, delete. Writes the "pages" and "rotations" options. */
export function PdfPagesEditor({ files, setOption }: EditorProps) {
  const file = files[0];
  const [items, setItems] = useState<PageItem[]>([]);
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const [error, setError] = useState<string>();
  const [dragged, setDragged] = useState<number>();

  useEffect(() => {
    if (!file) return;
    let alive = true;
    const urls: string[] = [];
    setItems([]);
    setThumbnails([]);
    setError(undefined);
    void (async () => {
      try {
        const pdf = await openPdfFile(file);
        if (!alive) return;
        setItems(Array.from({ length: pdf.numPages }, (_, index) => ({ page: index + 1, rotation: 0, deleted: false })));
        for (let page = 1; page <= Math.min(pdf.numPages, MAX_THUMBNAILS) && alive; page++) {
          const { url } = await renderPage(pdf, page, 120);
          urls.push(url);
          if (alive) setThumbnails([...urls]);
        }
        void pdf.loadingTask.destroy();
      } catch (caught) {
        if (alive) setError(caught instanceof Error ? caught.message : String(caught));
      }
    })();
    return () => {
      alive = false;
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [file]);

  useEffect(() => {
    if (items.length === 0) return;
    const kept = items.filter((item) => !item.deleted);
    setOption("pages", kept.map((item) => item.page).join(", "));
    setOption("rotations", items.filter((item) => item.rotation).map((item) => `${item.page}:${item.rotation}`).join(", "));
  }, [items, setOption]);

  const update = (index: number, change: Partial<PageItem>) => setItems((current) => current.map((item, other) => (other === index ? { ...item, ...change } : item)));
  const move = (from: number, to: number) =>
    setItems((current) => {
      if (to < 0 || to >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved!);
      return next;
    });

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (items.length === 0) return <p className="caption">{t("Lecture des pages…")}</p>;
  const kept = items.filter((item) => !item.deleted).length;

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between">
        <h2 className="caption">{t("Pages · glissez pour réordonner")}</h2>
        <span className="caption">
          {t("{kept} sur {total} gardées", { kept, total: items.length })}
        </span>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-3">
        {items.map((item, index) => (
          <li
            key={item.page}
            draggable
            onDragStart={(event) => {
              setDragged(index);
              event.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(event) => {
              // Only page tiles are reordered here: files dropped on the page go to the drop zone.
              if (dragged === undefined) return;
              event.preventDefault();
              event.stopPropagation();
            }}
            onDrop={(event) => {
              if (dragged === undefined) return;
              event.preventDefault();
              event.stopPropagation();
              move(dragged, index);
              setDragged(undefined);
            }}
            onDragEnd={() => setDragged(undefined)}
            className={cn(
              "group grid cursor-grab gap-1.5 rounded-lg border bg-card p-2 transition-opacity active:cursor-grabbing",
              item.deleted && "opacity-40",
              dragged === index && "opacity-50 ring-2 ring-primary",
            )}
          >
            <div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded bg-muted">
              {thumbnails[item.page - 1] ? (
                <img
                  src={thumbnails[item.page - 1]}
                  alt={t("Page {number}", { number: item.page })}
                  className="max-h-full max-w-full shadow-sm transition-transform"
                  style={{ transform: `rotate(${item.rotation}deg)` }}
                  draggable={false}
                />
              ) : (
                <span className="caption">{item.page}</span>
              )}
            </div>
            <div className="flex items-center justify-between">
              <span className="caption tabular-nums">p. {item.page}{item.rotation ? ` · ${item.rotation}°` : ""}</span>
              <span className="flex">
                <Button variant="ghost" size="icon-xs" onClick={() => move(index, index - 1)} aria-label={t("Déplacer la page {number} vers la gauche", { number: item.page })}><ChevronLeft /></Button>
                <Button variant="ghost" size="icon-xs" onClick={() => move(index, index + 1)} aria-label={t("Déplacer la page {number} vers la droite", { number: item.page })}><ChevronRight /></Button>
                <Button variant="ghost" size="icon-xs" onClick={() => update(index, { rotation: (item.rotation + 90) % 360 })} aria-label={t("Faire pivoter la page {number}", { number: item.page })}><RotateCw /></Button>
                <Button variant="ghost" size="icon-xs" onClick={() => update(index, { deleted: !item.deleted })} aria-label={item.deleted ? t("Garder la page {number}", { number: item.page }) : t("Supprimer la page {number}", { number: item.page })}>
                  {item.deleted ? <Undo2 /> : <Trash />}
                </Button>
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
