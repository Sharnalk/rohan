import { CircleCheck, CircleX, Cpu, LoaderCircle, Play, Server } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ALIASES } from "../../files/detect";
import { checkJob, jobQueue } from "../../jobs/queue";
import { acceptsFormat, CATEGORIES } from "../../operations/registry";
import { rememberTool } from "../../operations/search";
import { defaultOptions, type FileOperation, type Options, type OptionValue } from "../../operations/types";
import { updateSettings } from "../../settings";
import { trackEvent } from "../analytics";
import { Dropzone } from "../components/dropzone";
import { FileList } from "../components/file-list";
import { JobList } from "../components/job-list";
import { lastResult, ResultPanel } from "../components/result-panel";
import { OptionsForm } from "../components/options-form";
import { SignatureGuide } from "../components/signature-guide";
import { EDITORS } from "../editors";
import { href } from "../router";
import { takeHandoffFiles, takeHandoffOptions, useJobs, useServerStatus, useSettings } from "../state";
import { t } from "../../i18n";

type Readiness = { state: "idle" } | { state: "validating" } | { state: "ready" } | { state: "invalid"; problem: string };

function acceptAttribute(operation: FileOperation): string | undefined {
  if (operation.inputs.includes("*")) return undefined;
  const otherSpellings = Object.keys(ALIASES).filter((extension) => operation.inputs.includes(ALIASES[extension]!));
  return [...operation.inputs, ...otherSpellings].map((extension) => `.${extension}`).join(",");
}

/**
 * The page of a file tool: files → (inspection) → settings → run → jobs and results.
 * Tools with a visual editor (pages, stamp, trim…) get it above the generic settings.
 */
export function OperationView({ operation }: { operation: FileOperation }) {
  const [files, setFiles] = useState<File[]>(() => takeHandoffFiles().slice(0, operation.maxFiles ?? Infinity));
  const [options, setOptions] = useState<Options>(() => ({ ...defaultOptions(operation), ...takeHandoffOptions() }));
  const [readiness, setReadiness] = useState<Readiness>({ state: "idle" });
  const jobs = useJobs().filter((job) => job.operationId === operation.id);
  const settings = useSettings();
  const server = useServerStatus();
  const editor = EDITORS[operation.id];
  const category = CATEGORIES.find((candidate) => candidate.id === operation.category)!;

  const setOption = useCallback((key: string, value: OptionValue) => setOptions((current) => ({ ...current, [key]: value })), []);
  const addFiles = useCallback(
    (added: File[]) => setFiles((current) => (operation.maxFiles === 1 ? added.slice(0, 1) : [...current, ...added].slice(0, operation.maxFiles ?? Infinity))),
    [operation.maxFiles],
  );

  useEffect(() => rememberTool(operation.id), [operation.id]);

  // Validation runs on every change; a newer run discards the result of an older one.
  useEffect(() => {
    if (files.length === 0) return setReadiness({ state: "idle" });
    let current = true;
    setReadiness({ state: "validating" });
    void checkJob(operation, files, options).then((problem) => {
      if (current) setReadiness(problem ? { state: "invalid", problem } : { state: "ready" });
    });
    return () => {
      current = false;
    };
  }, [operation, files, options]);

  const needsServer = operation.runtime === "server";
  const serverReady = !needsServer || (server?.available === true && server.operations.includes(operation.id));
  const canRun = readiness.state === "ready" && serverReady && (!needsServer || settings.allowServer);
  const editorFields = new Set(editor?.handles ?? []);
  const formFields = operation.fields.filter((field) => !editorFields.has(field.key));
  const multiple = operation.maxFiles !== 1;
  const accepts = useMemo(() => (format: string) => acceptsFormat(operation, format), [operation]);

  const result = lastResult(jobs);

  const run = () => {
    if (!canRun) return;
    jobQueue.add(operation, files, options);
    trackEvent("run", { tool: operation.id, files: files.length });
  };

  return (
    <div className="mx-auto grid max-w-4xl gap-8 px-4 py-8 sm:px-8">
      <header>
        <a href={href({ page: "category", category: operation.category })} className="caption hover:text-foreground">
          {category.name}
        </a>
        <h1 className="mt-1 text-xl font-semibold tracking-tight">{operation.name}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{operation.description}</p>
        <p className="caption mt-3 flex items-center gap-1.5">
          {needsServer ? <Server className="size-3.5" /> : <Cpu className="size-3.5" />}
          {needsServer ? t("Sur le serveur rohan") : t("Dans votre navigateur")} ·{" "}
          {operation.inputs.includes("*") ? t("tout fichier") : operation.inputs.join(" ")} → {operation.outputs.includes("*") ? t("fichiers") : operation.outputs.join(" ")}
          {operation.batch === "all" ? ` · ${t("un résultat pour tous les fichiers")}` : multiple ? ` · ${t("par lot : un résultat par fichier")}` : ""}
        </p>
      </header>

      {needsServer && <ServerNotice available={serverReady} loading={server === undefined} allowed={settings.allowServer} />}

      <section className="grid gap-3" aria-label={t("Fichiers à traiter")}>
        <Dropzone
          onFiles={addFiles}
          accept={acceptAttribute(operation)}
          multiple={multiple}
          compact={files.length > 0}
          title={files.length > 0 ? (multiple ? t("Ajouter des fichiers") : t("Remplacer le fichier")) : multiple ? t("Choisir des fichiers") : t("Choisir un fichier")}
          hint={operation.inputs.includes("*") ? t("tout type de fichier") : operation.inputs.map((format) => format.toUpperCase()).join(", ")}
        />
        <FileList
          files={files}
          accepts={accepts}
          onRemove={(index) => setFiles((current) => current.filter((_, other) => other !== index))}
          onMove={operation.batch === "all" ? (from, to) => setFiles((current) => {
            const next = [...current];
            const [moved] = next.splice(from, 1);
            next.splice(to, 0, moved!);
            return next;
          }) : undefined}
        />
      </section>

      <SignatureGuide operationId={operation.id} files={files} options={options} setOption={setOption} />

      {editor && files.length > 0 && (
        <section aria-label={t("Éditeur")}>
          <editor.component files={files} options={options} setOption={setOption} />
        </section>
      )}

      {formFields.length > 0 && (
        <section className="grid gap-4 rounded-lg border bg-card p-4" aria-label={t("Réglages")}>
          <h2 className="caption">{t("Réglages")}</h2>
          <OptionsForm fields={formFields} options={options} onChange={setOption} />
        </section>
      )}

      {/* On phones the action stays at the bottom of the screen, under the thumb. */}
      <div className="flex flex-wrap items-center gap-3 max-sm:sticky max-sm:bottom-0 max-sm:z-10 max-sm:-mx-4 max-sm:border-t max-sm:bg-background/95 max-sm:px-4 max-sm:py-3 max-sm:backdrop-blur">
        <Button size="lg" onClick={run} disabled={!canRun} className="max-sm:order-last max-sm:w-full">
          <Play /> {operation.batch === "each" && files.length > 1 ? t("Lancer sur {count} fichiers", { count: files.length }) : t("Lancer")}
        </Button>
        <ReadinessLine readiness={readiness} />
      </div>

      {result.length > 0 && <ResultPanel jobs={result} onRestart={() => setFiles([])} />}
      <JobList jobs={jobs.filter((job) => !result.includes(job))} />
    </div>
  );
}

function ReadinessLine({ readiness }: { readiness: Readiness }) {
  if (readiness.state === "idle") return <span className="text-sm text-muted-foreground">{t("Ajoutez un fichier pour commencer.")}</span>;
  if (readiness.state === "validating") {
    return (
      <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin" /> {t("Vérification des fichiers…")}
      </span>
    );
  }
  if (readiness.state === "invalid") {
    return (
      <span className="flex items-center gap-1.5 text-sm text-destructive" role="alert">
        <CircleX className="size-4 shrink-0" /> {t(readiness.problem)}
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1.5 text-sm text-success">
      <CircleCheck className="size-4" /> {t("Prêt")}
    </span>
  );
}

function ServerNotice({ available, loading, allowed }: { available: boolean; loading: boolean; allowed: boolean }) {
  if (loading) return null;
  if (!available) {
    return (
      <div className="rounded-lg border border-dashed px-4 py-3 text-sm" role="status">
        <p className="font-medium">{t("Le serveur de traitement n'est pas disponible ici")}</p>
        <p className="mt-1 text-muted-foreground">
          {t("Cet outil a besoin de logiciels (Ghostscript, qpdf ou LibreOffice) que les navigateurs n'ont pas. Il fonctionne sur un rohan auto-hébergé avec son serveur :")}{" "}
          <code className="font-mono text-xs">docker compose up</code>.
        </p>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3">
      <Switch id="allow-server" checked={allowed} onCheckedChange={(checked) => updateSettings({ allowServer: checked })} className="mt-0.5" />
      <div className="grid gap-1 text-sm">
        <Label htmlFor="allow-server">{t("Envoyer les fichiers au serveur rohan pour ce type d'outil")}</Label>
        <p className="text-muted-foreground">
          {t("Contrairement aux autres outils, celui-ci envoie votre fichier. Le serveur le garde le temps du traitement, le supprime aussitôt après et n'en garde aucune trace. Modifiable dans les paramètres.")}
        </p>
      </div>
    </div>
  );
}
