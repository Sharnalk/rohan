import { Eraser, MousePointerClick, PenLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { fileOption, stringOption } from "../../operations/types";
import { openPdfFile, renderPage } from "../../pdf/render-page";
import type { EditorProps } from ".";
import { t } from "../../i18n";
import { href } from "../router";

const PREVIEW_WIDTH = 520;

/** Page preview: click to place the text or image. A pad to draw a signature, used as the image. */
export function PdfStampEditor({ files, options, setOption }: EditorProps) {
  const file = files[0];
  const previewPage = Math.max(1, Number(/\d+/.exec(stringOption(options, "pages"))?.[0] ?? 1));
  const [page, setPage] = useState<{ url: string; widthPt: number; heightPt: number }>();
  const [pageCount, setPageCount] = useState(0);
  const [error, setError] = useState<string>();
  const image = fileOption(options, "image");
  const [imageUrl, setImageUrl] = useState<string>();

  useEffect(() => {
    if (!file) return;
    let alive = true;
    let url: string | undefined;
    setError(undefined);
    void (async () => {
      try {
        const pdf = await openPdfFile(file);
        if (!alive) return;
        setPageCount(pdf.numPages);
        const rendered = await renderPage(pdf, Math.min(previewPage, pdf.numPages), PREVIEW_WIDTH);
        url = rendered.url;
        if (alive) setPage(rendered);
        void pdf.loadingTask.destroy();
      } catch (caught) {
        if (alive) setError(caught instanceof Error ? caught.message : String(caught));
      }
    })();
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, previewPage]);

  useEffect(() => {
    if (!image) return setImageUrl(undefined);
    const url = URL.createObjectURL(image);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  const x = Number(options.x) || 0;
  const y = Number(options.y) || 0;
  const kind = stringOption(options, "kind");
  // Text size in pixels of the preview: points scaled like the page.
  const scale = page ? PREVIEW_WIDTH / page.widthPt : 1;

  return (
    <div className="grid gap-4 lg:grid-cols-[auto_1fr]">
      <div className="grid gap-2">
        <h2 className="caption flex items-center gap-1.5">
          <MousePointerClick className="size-3.5" /> {t("Cliquez là où le placer · page {page} sur {total}", { page: Math.min(previewPage, pageCount || 1), total: pageCount || "…" })}
        </h2>
        <div
          className="relative cursor-crosshair overflow-hidden rounded-md border bg-white shadow-sm"
          style={{ width: PREVIEW_WIDTH, maxWidth: "100%", aspectRatio: page ? `${page.widthPt} / ${page.heightPt}` : "3 / 4" }}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setOption("x", Math.round(((event.clientX - box.left) / box.width) * 1000) / 10);
            setOption("y", Math.round(((event.clientY - box.top) / box.height) * 1000) / 10);
          }}
        >
          {page && <img src={page.url} alt={t("Aperçu de la page")} className="size-full" draggable={false} />}
          <div className="pointer-events-none absolute" style={{ left: `${x}%`, top: `${y}%`, width: kind === "image" ? `${Number(options.width) || 25}%` : undefined }}>
            {kind === "image" && imageUrl && <img src={imageUrl} alt="" className="w-full outline outline-1 outline-primary/70" />}
            {kind === "image" && !imageUrl && <div className="aspect-[3/1] w-full border-2 border-dashed border-primary bg-primary/10" />}
            {kind !== "image" && (
              <span
                className="block whitespace-pre font-[Helvetica,Arial,sans-serif] leading-[1.2] outline outline-1 outline-primary/70"
                style={{ fontSize: (Number(options.fontSize) || 14) * scale, color: stringOption(options, "color") || "#000" }}
              >
                {stringOption(options, "text") || t("Votre texte")}
              </span>
            )}
          </div>
        </div>
        <p className="caption">
          Position: {x}% from the left, {y}% from the top
        </p>
      </div>
      {kind === "image" && <SignaturePad onSignature={(signature) => setOption("image", signature)} />}
    </div>
  );
}

/** Draw with the mouse, a finger or a pen; the drawing becomes a transparent PNG. */
function SignaturePad({ onSignature }: { onSignature: (file: File) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const element = canvas.current!;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    element.width = element.clientWidth * ratio;
    element.height = element.clientHeight * ratio;
    const context = element.getContext("2d")!;
    context.scale(ratio, ratio);
    context.lineWidth = 2.2;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#0b1f4a";
  }, []);

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top] as const;
  };

  return (
    <div className="grid content-start gap-2">
      <h2 className="caption flex items-center gap-1.5">
        <PenLine className="size-3.5" /> {t("Dessiner une signature")}
      </h2>
      <canvas
        ref={canvas}
        className="h-40 w-full touch-none rounded-md border bg-white"
        aria-label={t("Zone de signature : dessinez à la souris, au doigt ou au stylet")}
        onPointerDown={(event) => {
          drawing.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          const context = event.currentTarget.getContext("2d")!;
          const [x, y] = point(event);
          context.beginPath();
          context.moveTo(x, y);
        }}
        onPointerMove={(event) => {
          if (!drawing.current) return;
          const context = event.currentTarget.getContext("2d")!;
          const [x, y] = point(event);
          context.lineTo(x, y);
          context.stroke();
          setEmpty(false);
        }}
        onPointerUp={() => {
          drawing.current = false;
        }}
      />
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={empty}
          onClick={() =>
            canvas.current!.toBlob((blob) => {
              if (blob) onSignature(new File([blob], "signature.png", { type: "image/png" }));
            }, "image/png")
          }
        >
          Utiliser cette signature
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            const element = canvas.current!;
            element.getContext("2d")!.clearRect(0, 0, element.width, element.height);
            setEmpty(true);
          }}
        >
          <Eraser /> {t("Effacer")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("Une signature dessinée est une image : elle montre qui a donné son accord, mais ne prouve rien à elle seule. Pour une signature vérifiable, utilisez « Signer avec un certificat » après cette étape.")}{" "}
        <a className="text-primary hover:underline" href={href({ page: "tool", id: "pdf-sign" })}>{t("Signer avec un certificat")}</a>
      </p>
    </div>
  );
}
