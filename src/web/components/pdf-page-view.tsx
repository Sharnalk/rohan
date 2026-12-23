import { ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import type { PDFDocumentProxy, PageViewport } from "pdfjs-dist/legacy/build/pdf.mjs";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Box } from "../../pdf/page-text";
import { openPdfFile, renderPage } from "../../pdf/render-page";
import type { Zone } from "../../operations/zones";
import { t } from "../../i18n";

const PAGE_WIDTH = 860;

/** Opens a PDF for an editor, and closes it when the file changes. */
export function usePdf(file: Blob | undefined): { pdf?: PDFDocumentProxy; error?: string } {
  const [state, setState] = useState<{ pdf?: PDFDocumentProxy; error?: string }>({});
  useEffect(() => {
    if (!file) return;
    let alive = true;
    let opened: PDFDocumentProxy | undefined;
    openPdfFile(file)
      .then((pdf) => {
        opened = pdf;
        if (alive) setState({ pdf });
        else void pdf.loadingTask.destroy();
      })
      .catch((error: unknown) => alive && setState({ error: error instanceof Error ? error.message : String(error) }));
    return () => {
      alive = false;
      void opened?.loadingTask.destroy();
      setState({});
    };
  }, [file]);
  return state;
}

/** A rectangle in points (PDF space) → fractions of the page as shown, its rotation included. */
export function toZone(box: Box, viewport: PageViewport): Zone {
  const [x1, y1] = viewport.convertToViewportPoint(box.x, box.y) as [number, number];
  const [x2, y2] = viewport.convertToViewportPoint(box.x + box.width, box.y + box.height) as [number, number];
  return {
    x: Math.min(x1, x2) / viewport.width, y: Math.min(y1, y2) / viewport.height,
    width: Math.abs(x2 - x1) / viewport.width, height: Math.abs(y2 - y1) / viewport.height,
  };
}

export const zoneStyle = (zone: Zone) => ({ left: `${zone.x * 100}%`, top: `${zone.y * 100}%`, width: `${zone.width * 100}%`, height: `${zone.height * 100}%` });

/** One page of a PDF, as wide as the editor allows, with `children` laid over it and buttons to change page. */
export function PdfPageView({ pdf, page, onPage, children }: { pdf: PDFDocumentProxy; page: number; onPage: (page: number) => void; children?: ReactNode }) {
  const [image, setImage] = useState<{ url: string; widthPt: number; heightPt: number }>();

  useEffect(() => {
    let alive = true;
    let url: string | undefined;
    renderPage(pdf, page, PAGE_WIDTH)
      .then((rendered) => {
        url = rendered.url;
        if (alive) setImage(rendered);
        else URL.revokeObjectURL(url);
      })
      // The PDF was closed while drawing: a new one is on its way.
      .catch(() => {});
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [pdf, page]);

  return (
    <div className="grid gap-2">
      {pdf.numPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Button size="icon-sm" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={t("Page précédente")}><ChevronLeft className="rtl:-scale-x-100" /></Button>
          <span className="caption tabular-nums">{t("Page {page} sur {total}", { page, total: pdf.numPages })}</span>
          <Button size="icon-sm" variant="outline" disabled={page >= pdf.numPages} onClick={() => onPage(page + 1)} aria-label={t("Page suivante")}><ChevronRight className="rtl:-scale-x-100" /></Button>
        </div>
      )}
      {/* The page itself reads left to right in every language: positions are in percent from its left. */}
      <div dir="ltr" className="relative w-full overflow-hidden rounded-md border bg-white shadow-sm" style={{ aspectRatio: image ? `${image.widthPt} / ${image.heightPt}` : "3 / 4" }}>
        {image ? <img src={image.url} alt={t("Aperçu de la page")} className="size-full" draggable={false} /> : <LoaderCircle className="absolute inset-0 m-auto animate-spin text-neutral-400" />}
        {image && children}
      </div>
    </div>
  );
}
