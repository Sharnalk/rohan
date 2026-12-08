import { ArrowDown, ArrowUp, Play, Plus, Trash2, Workflow as WorkflowIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { jobQueue } from "../../jobs/queue";
import { accepts, chainable, type Workflow, type WorkflowStep, workflowOperation } from "../../jobs/workflow";
import { CATEGORIES, getOperation, OPERATIONS } from "../../operations/registry";
import { defaultOptions, type FileOperation } from "../../operations/types";
import { trackEvent } from "../analytics";
import { Dropzone } from "../components/dropzone";
import { FileList } from "../components/file-list";
import { JobList } from "../components/job-list";
import { lastResult, ResultPanel } from "../components/result-panel";
import { OptionsForm } from "../components/options-form";
import { href, navigate } from "../router";
import { takeHandoffFiles, useJobs } from "../state";
import { createWorkflow, deleteWorkflow, saveWorkflow, useWorkflows } from "../workflows";
import { t } from "../../i18n";

const FILE_OPERATIONS = OPERATIONS.filter((operation): operation is FileOperation => operation.kind === "file" && chainable(operation));

function fileOperation(id: string): FileOperation | undefined {
  const operation = getOperation(id);
  return operation?.kind === "file" ? operation : undefined;
}

export function stepsSummary(workflow: Workflow): string {
  return workflow.steps.map((step) => getOperation(step.operationId)?.name ?? "?").join(" → ") || t("Aucune étape");
}

/** #/workflows: the saved workflows. */
export function WorkflowsView() {
  const workflows = useWorkflows();
  return (
    <div className="mx-auto grid max-w-4xl gap-6 px-4 py-8 sm:px-8">
      <header className="flex items-start gap-3">
        <WorkflowIcon className="mt-1 size-5 text-muted-foreground" />
        <div className="flex-1">
          <h1 className="text-xl font-semibold tracking-tight">{t("Chaînes d'outils")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Enchaînez des outils (redimensionner, puis convertir, puis rassembler en PDF…) et enregistrez la chaîne pour la relancer sur d'autres fichiers. Enregistrées dans ce navigateur uniquement.")}
            <a href={href({ page: "guide" })} className="ms-1 text-primary hover:underline">{t("Comment ça marche ?")}</a>
          </p>
        </div>
        <Button onClick={() => navigate({ page: "workflow", id: createWorkflow().id })}><Plus /> {t("Nouvelle")}</Button>
      </header>
      {workflows.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">{t("Aucune chaîne pour l'instant.")}</p>
      ) : (
        <div className="divide-y overflow-hidden rounded-lg border bg-card">
          {workflows.map((workflow) => (
            <div key={workflow.id} className="flex items-center gap-3 px-4 py-3">
              <a href={href({ page: "workflow", id: workflow.id })} className="min-w-0 flex-1 hover:text-primary">
                <p className="text-sm font-medium">{workflow.name}</p>
                <p className="truncate text-sm text-muted-foreground">{stepsSummary(workflow)}</p>
              </a>
              <Button variant="ghost" size="icon-sm" aria-label={t("Supprimer {name}", { name: workflow.name })} onClick={() => deleteWorkflow(workflow.id)}><Trash2 /></Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** #/workflow/<id>: edit the steps, then run them on files. Every change is saved at once. */
export function WorkflowView({ id }: { id: string }) {
  const workflow = useWorkflows().find((candidate) => candidate.id === id);
  const [files, setFiles] = useState<File[]>(takeHandoffFiles);
  const operation = useMemo(() => workflow && workflowOperation(workflow), [workflow]);
  const jobs = useJobs().filter((job) => job.operationId === operation?.id);
  const result = lastResult(jobs);

  if (!workflow || !operation) {
    return (
      <div className="mx-auto max-w-xl px-6 py-24 text-center">
        <h1 className="text-xl font-semibold">{t("Cette chaîne n'existe pas")}</h1>
        <a href={href({ page: "workflows" })} className="mt-2 inline-block text-sm text-primary hover:underline">{t("Toutes les chaînes")}</a>
      </div>
    );
  }

  const update = (change: Partial<Workflow>) => saveWorkflow({ ...workflow, ...change });
  const setStep = (index: number, step: WorkflowStep) => update({ steps: workflow.steps.map((other, at) => (at === index ? step : other)) });
  const move = (from: number, to: number) => {
    const steps = [...workflow.steps];
    const [moved] = steps.splice(from, 1);
    steps.splice(to, 0, moved!);
    update({ steps });
  };
  const lastOutputs = workflow.steps.length > 0 ? fileOperation(workflow.steps.at(-1)!.operationId)?.outputs : undefined;
  const candidates = FILE_OPERATIONS.filter((candidate) => accepts(candidate, lastOutputs));
  const run = () => {
    jobQueue.add(operation, files, {});
    trackEvent("run", { tool: "workflow", steps: workflow.steps.length, files: files.length });
  };

  return (
    <div className="mx-auto grid max-w-4xl gap-8 px-4 py-8 sm:px-8">
      <header className="grid gap-2">
        <a href={href({ page: "workflows" })} className="caption hover:text-foreground">{t("Chaînes d'outils")}</a>
        <Label htmlFor="workflow-name" className="sr-only">{t("Nom")}</Label>
        <Input id="workflow-name" value={workflow.name} onChange={(event) => update({ name: event.target.value })} className="h-10 text-lg font-semibold" />
      </header>

      <section className="grid gap-2" aria-label={t("Étapes")}>
        {workflow.steps.map((step, index) => {
          const stepOperation = fileOperation(step.operationId);
          const fields = stepOperation?.fields.filter((field) => field.kind !== "file") ?? [];
          return (
            <div key={index} className="grid gap-2">
              {index > 0 && <ArrowDown className="mx-auto size-4 text-muted-foreground" aria-hidden />}
              <div className="grid gap-4 rounded-lg border bg-card p-4">
                <div className="flex items-center gap-2">
                  <span className="caption grid size-6 place-items-center rounded-full border">{index + 1}</span>
                  <p className="flex-1 text-sm font-medium">{stepOperation?.name ?? t("Outil inconnu")}</p>
                  <Button variant="ghost" size="icon-sm" aria-label="Monter" disabled={index === 0} onClick={() => move(index, index - 1)}><ArrowUp /></Button>
                  <Button variant="ghost" size="icon-sm" aria-label="Descendre" disabled={index === workflow.steps.length - 1} onClick={() => move(index, index + 1)}><ArrowDown /></Button>
                  <Button variant="ghost" size="icon-sm" aria-label={t("Supprimer l'étape")} onClick={() => update({ steps: workflow.steps.filter((_, at) => at !== index) })}><Trash2 /></Button>
                </div>
                {stepOperation && fields.length > 0 && (
                  <OptionsForm
                    fields={fields}
                    options={{ ...defaultOptions(stepOperation), ...step.options }}
                    onChange={(key, value) => setStep(index, { ...step, options: { ...step.options, [key]: value } })}
                  />
                )}
              </div>
            </div>
          );
        })}
        {workflow.steps.length > 0 && <ArrowDown className="mx-auto size-4 text-muted-foreground" aria-hidden />}
        {/* Remounted after each pick, so that it shows its placeholder again. */}
        <Select key={workflow.steps.length} onValueChange={(operationId) => update({ steps: [...workflow.steps, { operationId, options: {} }] })}>
          <SelectTrigger className="w-full border-dashed" aria-label={t("Ajouter une étape")}>
            <SelectValue placeholder={workflow.steps.length === 0 ? t("Choisir le premier outil…") : t("Ajouter une étape…")} />
          </SelectTrigger>
          <SelectContent>
            {CATEGORIES.map((category) => {
              const inCategory = candidates.filter((candidate) => candidate.category === category.id);
              if (inCategory.length === 0) return null;
              return (
                <SelectGroup key={category.id}>
                  <SelectLabel>{category.name}</SelectLabel>
                  {inCategory.map((candidate) => <SelectItem key={candidate.id} value={candidate.id}>{candidate.name}</SelectItem>)}
                </SelectGroup>
              );
            })}
          </SelectContent>
        </Select>
      </section>

      {workflow.steps.length > 0 && (
        <section className="grid gap-3" aria-label={t("Fichiers à traiter")}>
          <h2 className="caption">{t("Lancer")}</h2>
          <Dropzone
            onFiles={(added) => setFiles((current) => [...current, ...added])}
            multiple
            compact={files.length > 0}
            title={files.length > 0 ? t("Ajouter des fichiers") : t("Choisir des fichiers")}
            hint={operation.inputs.includes("*") ? t("tout type de fichier") : operation.inputs.map((format) => format.toUpperCase()).join(", ")}
          />
          <FileList
            files={files}
            onRemove={(index) => setFiles((current) => current.filter((_, other) => other !== index))}
            onMove={(from, to) => setFiles((current) => {
              const next = [...current];
              const [moved] = next.splice(from, 1);
              next.splice(to, 0, moved!);
              return next;
            })}
          />
          <div className="flex items-center gap-3">
            <Button onClick={run} disabled={files.length === 0}><Play /> {t("Lancer les {count} étapes", { count: workflow.steps.length })}</Button>
            {files.length > 0 && <Button variant="ghost" onClick={() => setFiles([])}>{t("Tout retirer")}</Button>}
          </div>
        </section>
      )}

      {result.length > 0 && <ResultPanel jobs={result} onRestart={() => setFiles([])} />}
      <JobList jobs={jobs.filter((job) => !result.includes(job))} />
    </div>
  );
}
