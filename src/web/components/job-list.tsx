import { Ban, Check, CircleX, Clock, Download, Eye, EyeOff, LoaderCircle, Server, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { formatBytes } from "../../files/detect";
import { type Job, jobQueue } from "../../jobs/queue";
import { zipFiles } from "../../operations/archives/zip";
import type { OutputFile } from "../../operations/types";
import { saveBlob } from "../state";
import { previewKind, ResultPreview } from "./result-preview";
import { msg, t } from "../../i18n";

/** Translated where shown. */
export const STATE_LABEL: Record<Job["state"], string> = {
  queued: msg("En attente"),
  processing: msg("En cours"),
  completed: msg("Terminé"),
  failed: msg("Échec"),
  cancelled: msg("Annulé"),
};

function StateIcon({ state }: { state: Job["state"] }) {
  const className = "size-4 shrink-0";
  if (state === "queued") return <Clock className={cn(className, "text-muted-foreground")} />;
  if (state === "processing") return <LoaderCircle className={cn(className, "animate-spin text-primary")} />;
  if (state === "completed") return <Check className={cn(className, "text-success")} />;
  if (state === "failed") return <CircleX className={cn(className, "text-destructive")} />;
  return <Ban className={cn(className, "text-muted-foreground")} />;
}

function duration(job: Job): string {
  if (!job.startedAt || !job.finishedAt) return "";
  const seconds = (job.finishedAt - job.startedAt) / 1000;
  return seconds < 1 ? "<1 s" : seconds < 60 ? `${seconds.toFixed(1)} s` : `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`;
}

async function downloadAsZip(outputs: OutputFile[], name: string): Promise<void> {
  saveBlob(await zipFiles(outputs), name);
}

/** Jobs with their state, progress and results. Shared by the tool pages and the activity page. */
export function JobList({ jobs, showOperation = false }: { jobs: Job[]; showOperation?: boolean }) {
  const finished = jobs.filter((job) => job.state === "completed");
  const allOutputs = finished.flatMap((job) => job.outputs);
  const [zipping, setZipping] = useState(false);

  if (jobs.length === 0) return null;
  return (
    <section aria-label={t("Tâches")} className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="caption">
          {jobs.length === 1 ? t("1 tâche") : t("{count} tâches", { count: jobs.length })} ·{" "}
          {finished.length === 1 ? t("1 terminée") : t("{count} terminées", { count: finished.length })}
        </h2>
        {allOutputs.length > 1 && (
          <Button
            size="sm"
            variant="outline"
            disabled={zipping}
            onClick={async () => {
              setZipping(true);
              try {
                await downloadAsZip(allOutputs, "rohan-results.zip");
              } finally {
                setZipping(false);
              }
            }}
          >
            {zipping ? <LoaderCircle className="animate-spin" /> : <Download />} {t("Tous les résultats (.zip)")}
          </Button>
        )}
      </div>
      <ul className="grid gap-2">
        {jobs.map((job) => (
          <JobRow key={job.id} job={job} showOperation={showOperation} />
        ))}
      </ul>
    </section>
  );
}

function JobRow({ job, showOperation }: { job: Job; showOperation: boolean }) {
  const [previewed, setPreviewed] = useState<OutputFile>();
  // A single text result (extracted text, report…) opens by itself when the job finishes.
  const single = job.outputs.length === 1 ? job.outputs[0] : undefined;
  useEffect(() => {
    if (single && previewKind(single.name) === "text") setPreviewed(single);
  }, [single]);
  const active = job.state === "queued" || job.state === "processing";
  const inputs = job.inputNames.length === 1 ? job.inputNames[0] : t("{count} fichiers", { count: job.inputNames.length });

  return (
    <li className="rounded-lg border bg-card" aria-live={active ? "polite" : undefined}>
      <div className="flex items-center gap-3 px-3 py-2.5">
        <StateIcon state={job.state} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm">
            {showOperation && <span className="text-muted-foreground">{job.operationName} · </span>}
            {inputs}
          </p>
          <p className={cn("caption truncate", job.state === "failed" && "text-destructive! normal-case tracking-normal")}>
            {job.state === "failed" ? t(job.error ?? "") : t(job.label ?? STATE_LABEL[job.state])}
            {job.state === "completed" && ` · ${duration(job)}`}
            {job.runtime === "server" && (
              <span className="ml-1 inline-flex items-center gap-1 align-middle">
                · <Server className="size-3" /> {t("serveur")}
              </span>
            )}
          </p>
        </div>
        {active ? (
          <Button variant="ghost" size="sm" onClick={() => jobQueue.cancel(job.id)}>
            <Square /> {t("Annuler")}
          </Button>
        ) : (
          <Button variant="ghost" size="icon-sm" onClick={() => jobQueue.remove(job.id)} aria-label={t("Retirer de la liste")}>
            <X />
          </Button>
        )}
      </div>
      {job.state === "processing" && (
        <div className="px-3 pb-3">
          {job.progress === undefined ? (
            <div className="h-1 overflow-hidden rounded-full bg-muted">
              <div className="h-full w-1/3 animate-[indeterminate_1.2s_ease-in-out_infinite] rounded-full bg-primary" />
            </div>
          ) : (
            <Progress value={job.progress * 100} className="h-1" />
          )}
        </div>
      )}
      {job.outputs.length > 0 && (
        <div className="border-t">
          <ul className="max-h-72 divide-y overflow-y-auto">
            {job.outputs.map((output, index) => (
              <li key={`${output.name}-${index}`} className="flex items-center gap-2 px-3 py-1.5">
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{output.name}</span>
                <span className="caption shrink-0">{formatBytes(output.blob.size)}</span>
                {previewKind(output.name) && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setPreviewed(previewed === output ? undefined : output)}
                    aria-label={previewed === output ? t("Masquer l'aperçu de {name}", { name: output.name }) : t("Aperçu de {name}", { name: output.name })}
                    aria-pressed={previewed === output}
                  >
                    {previewed === output ? <EyeOff /> : <Eye />}
                  </Button>
                )}
                <Button variant="ghost" size="icon-sm" onClick={() => saveBlob(output.blob, output.name)} aria-label={t("Télécharger {name}", { name: output.name })}>
                  <Download />
                </Button>
              </li>
            ))}
          </ul>
          {previewed && (
            <div className="border-t p-3">
              <ResultPreview name={previewed.name} blob={previewed.blob} />
            </div>
          )}
          {job.outputs.length > 1 && (
            <div className="flex justify-end border-t px-3 py-2">
              <Button size="sm" variant="secondary" onClick={() => void downloadAsZip(job.outputs, `${job.operationId}-results.zip`)}>
                <Download /> {t("Télécharger les {count} fichiers (.zip)", { count: job.outputs.length })}
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
