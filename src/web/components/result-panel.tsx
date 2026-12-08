import { CircleCheck, Download, LoaderCircle, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { extensionOf, formatBytes, MIME_TYPES } from "../../files/detect";
import type { Job } from "../../jobs/queue";
import { zipFiles } from "../../operations/archives/zip";
import { operationsFor } from "../../operations/registry";
import { rememberTool } from "../../operations/search";
import type { FileOperation } from "../../operations/types";
import { navigate } from "../router";
import { saveBlob, setHandoffFiles } from "../state";
import { previewKind, ResultPreview } from "./result-preview";
import { t } from "../../i18n";

/** The jobs of the last click on Run, once they are all finished and at least one succeeded. */
export function lastResult(jobs: Job[]): Job[] {
  const batch = jobs[0]?.batch;
  const last = jobs.filter((job) => job.batch === batch);
  if (last.some((job) => job.state === "queued" || job.state === "processing")) return [];
  return last.filter((job) => job.state === "completed");
}

/** The end of a run: a big download, a preview, and the tools that can take the result next. */
export function ResultPanel({ jobs, onRestart }: { jobs: Job[]; onRestart?: () => void }) {
  const outputs = jobs.flatMap((job) => job.outputs);
  const single = outputs.length === 1 ? outputs[0] : undefined;
  const total = outputs.reduce((sum, output) => sum + output.blob.size, 0);
  const formats = [...new Set(outputs.map((output) => extensionOf(output.name)))];
  const next = formats.length === 1 ? operationsFor(formats).specific.filter((operation) => operation.id !== jobs[0]?.operationId).slice(0, 6) : [];
  const [zipping, setZipping] = useState(false);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), [jobs[0]?.batch]);

  const download = async () => {
    if (single) return saveBlob(single.blob, single.name);
    setZipping(true);
    try {
      saveBlob(await zipFiles(outputs), "rohan-resultats.zip");
    } finally {
      setZipping(false);
    }
  };
  const continueWith = (operation: FileOperation) => {
    setHandoffFiles(outputs.map((output) => new File([output.blob], output.name, { type: output.blob.type || MIME_TYPES[extensionOf(output.name)] })));
    rememberTool(operation.id);
    navigate({ page: "tool", id: operation.id });
  };

  return (
    <section ref={ref} aria-label={t("Résultat")} className="grid gap-4 rounded-xl border border-success/30 bg-success/5 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <CircleCheck className="mt-0.5 size-6 shrink-0 text-success" />
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight">{t("C'est prêt")}</h2>
          <p className="truncate text-sm text-muted-foreground">
            {single ? <span className="font-mono">{single.name}</span> : t("{count} fichiers", { count: outputs.length })} · {formatBytes(total)}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="lg" onClick={() => void download()} disabled={zipping} className="max-sm:flex-1">
          {zipping ? <LoaderCircle className="animate-spin" /> : <Download />} {single ? t("Télécharger") : t("Tout télécharger (.zip)")}
        </Button>
        {onRestart && (
          <Button size="lg" variant="outline" onClick={onRestart} className="max-sm:flex-1">
            <RotateCcw /> {t("Autres fichiers")}
          </Button>
        )}
      </div>
      {!single && (
        <ul className="max-h-60 divide-y overflow-y-auto rounded-lg border bg-background" aria-label={t("Fichiers produits")}>
          {outputs.map((output, index) => (
            <li key={`${output.name}-${index}`} className="flex items-center gap-2 py-1 pr-1 pl-3">
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{output.name}</span>
              <span className="caption shrink-0">{formatBytes(output.blob.size)}</span>
              <Button variant="ghost" size="icon-sm" onClick={() => saveBlob(output.blob, output.name)} aria-label={t("Télécharger {name}", { name: output.name })}>
                <Download />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {single && previewKind(single.name) && (
        <div className="overflow-hidden rounded-lg border bg-background p-2">
          <ResultPreview name={single.name} blob={single.blob} />
        </div>
      )}
      {next.length > 0 && (
        <div className="grid gap-2">
          <p className="caption">{t("Continuer avec ce résultat")}</p>
          <div className="flex flex-wrap gap-2">
            {next.map((operation) => (
              <Button key={operation.id} variant="outline" size="sm" onClick={() => continueWith(operation)}>{operation.name}</Button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
