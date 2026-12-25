import { LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Retouch } from "../../operations/images/retouch";
import { t } from "../../i18n";
import { usePreviewCanvas } from "../components/image-stage";
import type { EditorProps } from ".";

/** The first image as it will come out: the tool's own function, on a smaller picture, after each change. */
export function retouchPreview(retouch: Retouch) {
  return function RetouchPreview({ files, options }: EditorProps) {
    const { canvas: source, error } = usePreviewCanvas(files[0]!);
    const [problem, setProblem] = useState<string>();
    const shown = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
      if (!source) return;
      let alive = true;
      const work = document.createElement("canvas");
      work.width = source.width;
      work.height = source.height;
      work.getContext("2d", { willReadFrequently: true })!.drawImage(source, 0, 0);
      void Promise.resolve()
        .then(() => retouch(work, options))
        .then(() => {
          if (!alive || !shown.current) return;
          shown.current.width = work.width;
          shown.current.height = work.height;
          shown.current.getContext("2d")!.drawImage(work, 0, 0);
          setProblem(undefined);
        })
        // A field being typed ("" or 300 %): the last good picture stays.
        .catch((caught: unknown) => alive && setProblem(caught instanceof Error ? caught.message : String(caught)));
      return () => {
        alive = false;
      };
    }, [source, options]);

    if (error) return <p className="text-sm text-destructive">{t(error)}</p>;
    if (!source) return <LoaderCircle className="mx-auto my-16 animate-spin" />;
    return (
      <div className="grid gap-3 rounded-lg border bg-card p-4">
        <h2 className="caption">{files.length > 1 ? t("Aperçu sur la première image") : t("Aperçu")}</h2>
        <canvas ref={shown} role="img" aria-label={t("Aperçu")} className="mx-auto max-h-[60vh] max-w-full rounded-md" />
        {problem && <p className="text-sm text-destructive" role="alert">{t(problem)}</p>}
      </div>
    );
  };
}
