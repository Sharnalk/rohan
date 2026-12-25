import { LoaderCircle } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { toCanvas } from "../../operations/images/transform";
import { t } from "../../i18n";

/** Enough for a preview, light enough to redraw while a slider moves. */
const PREVIEW_SIZE = 1200;

/** The image of a file, small, in a canvas. Drawn by rohan's own decoder: HEIC, TIFF or PSD do not show in an <img>. */
export function usePreviewCanvas(file: File): { canvas?: HTMLCanvasElement; error?: string } {
  const [state, setState] = useState<{ canvas?: HTMLCanvasElement; error?: string }>({});
  useEffect(() => {
    let alive = true;
    setState({});
    void toCanvas(file, PREVIEW_SIZE)
      .then((canvas) => alive && setState({ canvas }))
      .catch((caught: unknown) => alive && setState({ error: caught instanceof Error ? caught.message : String(caught) }));
    return () => {
      alive = false;
    };
  }, [file]);
  return state;
}

/** An image as large as the editor allows, with `children` laid over it. */
export function ImageStage({ file, children }: { file: File; children: ReactNode }) {
  const { canvas, error } = usePreviewCanvas(file);
  const [url, setUrl] = useState<string>();
  useEffect(() => setUrl(canvas?.toDataURL("image/webp", 0.85)), [canvas]);
  if (error) return <p className="text-sm text-destructive">{t(error)}</p>;
  if (!url) return <LoaderCircle className="mx-auto my-16 animate-spin" />;
  return (
    <div dir="ltr" className="relative mx-auto w-fit">
      <img src={url} alt={file.name} className="max-h-[70vh] max-w-full rounded-md" draggable={false} />
      {children}
    </div>
  );
}
