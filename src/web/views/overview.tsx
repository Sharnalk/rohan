import { BadgeEuro, EyeOff, FileType, HardDrive, Play, Plus, Search, UserX, Workflow, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { CATEGORIES, conversionsFrom, OPERATIONS, operationsFor, operationsIn } from "../../operations/registry";
import { recentTools, rememberTool } from "../../operations/search";
import type { Category } from "../../operations/types";
import { Dropzone } from "../components/dropzone";
import { FileList } from "../components/file-list";
import { JobList } from "../components/job-list";
import { Menacing } from "../components/menacing";
import { ToolSearch } from "../components/tool-search";
import { OperationRow } from "../components/operation-row";
import { ToolRow } from "../components/tool-row";
import { accepts } from "../../jobs/workflow";
import { getOperation, rankFor } from "../../operations/registry";
import { href, navigate } from "../router";
import { setHandoffFiles, useDetected, useJobs } from "../state";
import { createWorkflow, useWorkflows } from "../workflows";
import { stepsSummary } from "./workflow-view";
import { msg, t } from "../../i18n";

const PROMISES: [LucideIcon, string][] = [
  [HardDrive, msg("Rien n'est envoyé sans votre accord")],
  [UserX, msg("Sans compte")],
  [EyeOff, msg("Sans publicité ni cookie")],
  [BadgeEuro, msg("Gratuit")],
];

/** Shown first to a new visitor; recently used tools replace them. */
const POPULAR = ["pdf-merge", "pdf-compress", "images-to-pdf", "image-convert", "image-compress", "video-convert", "pdf-to-text", "pdf-sign"];

/** The opening animation plays on the first visit of the home page in this tab only. */
let introPlayed = false;

/** The universal workspace: drop anything, see what can be done with it. */
export function Overview({ onSearch }: { onSearch: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [filter, setFilter] = useState<Category | "all">("all");
  const [recent] = useState(recentTools);
  const featured = (recent.length > 0 ? recent : POPULAR).slice(0, 8).flatMap((id) => getOperation(id) ?? []);
  const detected = useDetected(files);
  const jobs = useJobs();
  const addFiles = useCallback((added: File[]) => setFiles((current) => [...current, ...added]), []);
  const [dragging, setDragging] = useState(false);
  const [intro, setIntro] = useState(() => !introPlayed);
  useEffect(() => {
    introPlayed = true;
    // Long enough for the glyphs to land and tremble a moment, then they fade to their idle drift.
    const timer = setTimeout(() => setIntro(false), 2600);
    return () => clearTimeout(timer);
  }, []);
  // The word between brackets is highlighted; each language puts it where its grammar wants.
  const title = t("Que voulez-vous [faire] ?").split(/[[\]]/);
  const running = jobs.some((job) => job.state === "processing" || job.state === "queued") ? 1 : 0;

  // Files grouped by real format: each group gets the tools that take that format.
  const groups = useMemo(() => {
    const byFormat = new Map<string, File[]>();
    for (const file of files) {
      const format = detected.get(file)?.format;
      if (!format) continue;
      byFormat.set(format, [...(byFormat.get(format) ?? []), file]);
    }
    return [...byFormat].map(([format, group]) => {
      const { specific, generic } = operationsFor([format]);
      return { format, files: group, specific: rankFor(specific, group.length), generic, conversions: conversionsFrom(format) };
    });
  }, [files, detected]);
  const generic = operationsFor([]).generic;
  const formats = groups.map((group) => group.format);
  // Files of several formats: the tools that take them all at once (2 JPG + 1 PNG → Images to PDF).
  const together = groups.length > 1 ? rankFor(operationsFor(formats).specific, files.length) : [];
  const workflows = useWorkflows().filter((workflow) => {
    const first = workflow.steps[0] && getOperation(workflow.steps[0].operationId);
    return first?.kind === "file" && formats.every((format) => accepts(first, [format]));
  });
  const openWith = (id: string) => {
    setHandoffFiles(files);
    navigate({ page: "workflow", id });
  };

  return (
    <div data-intro={intro || undefined} className="relative isolate mx-auto max-w-4xl px-4 py-10 sm:px-8 sm:py-16">
      <div aria-hidden="true" className="bg-grid absolute inset-x-0 -top-10 -z-20 h-[520px]" />
      <header className="relative mb-6 grid gap-5">
        <Menacing active={dragging || running > 0} intro={intro} />
        <p className="rise caption flex items-center gap-2">
          <span className="size-1.5 rounded-full bg-success shadow-[0_0_8px_var(--success)]" />
          {t("{count} outils · tout se passe dans votre navigateur", { count: OPERATIONS.length })}
        </p>
        <h1 className="slam text-4xl font-semibold tracking-tight text-balance sm:text-6xl sm:leading-[1.02]">
          {title[0]}<span className="text-gradient">{title[1]}</span>{title[2]}
        </h1>
        <div className="rise" style={{ ["--i" as string]: 1 }}>
        <ToolSearch formats={formats} onOpen={(operation, preset) => {
          setHandoffFiles(files, preset);
          rememberTool(operation.id);
        }} />
        </div>
      </header>

      <div className="rise" style={{ ["--i" as string]: 2 }}>
      <Dropzone
        onFiles={addFiles}
        onDraggingChange={setDragging}
        compact={files.length > 0}
        title={files.length > 0 ? t("Ajouter des fichiers") : t("Choisir des fichiers")}
        hint={t("rohan propose quoi en faire")}
      />
      </div>
      <ul style={{ ["--i" as string]: 3 }} className="rise mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-muted-foreground" aria-label={t("Engagements")}>
        {PROMISES.map(([Icon, text]) => (
          <li key={text} className="flex items-center gap-1.5"><Icon className="size-3.5 text-success" /> {t(text)}</li>
        ))}
      </ul>

      {files.length > 0 && (
        <section className="mt-6 grid gap-6" aria-label={t("Vos fichiers")}>
          <div className="flex items-center justify-between">
            <h2 className="caption">{t("Vos fichiers")}</h2>
            <Button variant="ghost" size="sm" onClick={() => setFiles([])}>{t("Tout retirer")}</Button>
          </div>
          <FileList files={files} onRemove={(index) => setFiles((current) => current.filter((_, other) => other !== index))} />

          {together.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-medium">
                {t("Les {count} fichiers ensemble", { count: files.length })}<span className="text-muted-foreground"> · {t("{count} outils", { count: together.length })}</span>
              </h3>
              <div className="divide-y overflow-hidden rounded-lg border bg-card">
                {together.map((operation) => (
                  <OperationRow key={operation.id} operation={operation} onOpen={() => {
                    setHandoffFiles(files);
                    rememberTool(operation.id);
                  }} />
                ))}
              </div>
            </div>
          )}

          {groups.map((group) => (
            <div key={group.format}>
              <h3 className="mb-2 text-sm font-medium">
                <a href={href({ page: "format", format: group.format })} className="hover:text-primary">
                  {group.files.length > 1 ? t("{count} fichiers {format}", { count: group.files.length, format: group.format.toUpperCase() }) : t("Fichier {format}", { format: group.format.toUpperCase() })}
                </a>
                <span className="text-muted-foreground"> · {t("{count} outils", { count: group.specific.length })}</span>
              </h3>
              {group.conversions.length > 0 && (
                <div className="mb-3 flex flex-wrap items-center gap-1.5">
                  <span className="caption mr-1">{t("Convertir en")}</span>
                  {group.conversions.map(({ to, operation, preset }) => (
                    <a
                      key={to}
                      href={href({ page: "tool", id: operation.id })}
                      title={operation.name}
                      onClick={() => {
                        setHandoffFiles(group.files, preset);
                        rememberTool(operation.id);
                      }}
                      className="rounded-md border border-primary/30 bg-primary/8 px-2.5 py-1 font-mono text-xs font-medium text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
                    >
                      {to.toUpperCase()}
                    </a>
                  ))}
                </div>
              )}
              {group.specific.length > 0 ? (
                <div className="divide-y overflow-hidden rounded-lg border bg-card">
                  {group.specific.map((operation) => (
                    <OperationRow key={operation.id} operation={operation} onOpen={() => {
                      setHandoffFiles(group.files);
                      rememberTool(operation.id);
                    }} />
                  ))}
                </div>
              ) : (
                <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
                  {t("Pas encore d'outil dédié aux fichiers {format}. Les outils pour tout fichier, plus bas, fonctionnent.", { format: group.format.toUpperCase() })}
                </p>
              )}
            </div>
          ))}

          <div>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-medium"><Workflow className="size-4 text-muted-foreground" /> {t("Chaînes d'outils")}</h3>
            <div className="flex flex-wrap gap-2">
              {workflows.map((workflow) => (
                <Button key={workflow.id} variant="outline" size="sm" onClick={() => openWith(workflow.id)} title={stepsSummary(workflow)}>
                  <Play /> {workflow.name}
                </Button>
              ))}
              <Button variant="ghost" size="sm" onClick={() => openWith(createWorkflow().id)}><Plus /> {t("Enchaîner des outils sur ces fichiers")}</Button>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-medium">{t("Pour tout fichier")}</h3>
            <div className="flex flex-wrap gap-2">
              {generic.map((operation) => (
                <Button key={operation.id} variant="outline" size="sm" asChild>
                  <a href={href({ page: "tool", id: operation.id })} onClick={() => {
                    setHandoffFiles(files);
                    rememberTool(operation.id);
                  }}>
                    {operation.name}
                  </a>
                </Button>
              ))}
            </div>
          </div>
        </section>
      )}

      {jobs.length > 0 && (
        <div className="mt-10">
          <JobList jobs={jobs.slice(0, 5)} showOperation />
          {jobs.length > 5 && <a href={href({ page: "activity" })} className="mt-2 inline-block text-sm text-primary hover:underline">{t("Les {count} tâches", { count: jobs.length })}</a>}
        </div>
      )}

      {files.length === 0 && featured.length > 0 && (
        <section style={{ ["--i" as string]: 4 }} className="rise mt-12 grid gap-3" aria-label={recent.length > 0 ? t("Récents") : t("Populaires")}>
          <h2 className="caption">{recent.length > 0 ? t("Vos outils récents") : t("Les plus utilisés")}</h2>
          <div className="grid border-t sm:grid-cols-2 sm:gap-x-8">
            {featured.map((operation, index) => <ToolRow key={operation.id} operation={operation} index={index} />)}
          </div>
        </section>
      )}

      <section className="mt-12 grid gap-4" aria-label={t("Tous les outils")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="caption">{t("Tous les outils")}</h2>
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" asChild><a href={href({ page: "formats" })}><FileType /> {t("Formats")}</a></Button>
            <Button variant="ghost" size="sm" asChild><a href={href({ page: "workflows" })}><Workflow /> {t("Chaînes")}</a></Button>
            <Button variant="ghost" size="sm" onClick={onSearch}><Search /> {t("Rechercher")}</Button>
          </div>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]" role="tablist" aria-label={t("Catégories")}>
          {[{ id: "all" as const, name: t("Tout") }, ...CATEGORIES].map((category) => (
            <button
              key={category.id}
              type="button"
              role="tab"
              aria-selected={filter === category.id}
              onClick={() => setFilter(category.id)}
              className={cn(
                "h-9 shrink-0 rounded-full border px-4 text-sm font-medium transition-colors",
                filter === category.id ? "border-foreground bg-foreground text-background" : "bg-card hover:border-foreground/40",
              )}
            >
              {category.name}
            </button>
          ))}
        </div>
        <div className="grid border-t sm:grid-cols-2 sm:gap-x-8">
          {(filter === "all" ? OPERATIONS : operationsIn(filter)).map((operation, index) => <ToolRow key={operation.id} operation={operation} index={index} />)}
        </div>
      </section>
    </div>
  );
}
