import { BadgeEuro, EyeOff, FileType, HardDrive, Play, Plus, Search, UserX, Workflow, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { CATEGORIES, OPERATIONS, operationsFor, operationsIn } from "../../operations/registry";
import { recentTools, rememberTool } from "../../operations/search";
import type { Category } from "../../operations/types";
import { Dropzone } from "../components/dropzone";
import { FileList } from "../components/file-list";
import { JobList } from "../components/job-list";
import { OperationRow } from "../components/operation-row";
import { ToolCard } from "../components/tool-card";
import { accepts } from "../../jobs/workflow";
import { getOperation, rankFor } from "../../operations/registry";
import { href, navigate } from "../router";
import { setHandoffFiles, useDetected, useJobs } from "../state";
import { createWorkflow, useWorkflows } from "../workflows";
import { stepsSummary } from "./workflow-view";

const PROMISES: [LucideIcon, string][] = [
  [HardDrive, "Rien n'est envoyé sans votre accord"],
  [UserX, "Sans compte"],
  [EyeOff, "Sans publicité ni cookie"],
  [BadgeEuro, "Gratuit"],
];

/** Shown first to a new visitor; recently used tools replace them. */
const POPULAR = ["pdf-merge", "pdf-compress", "images-to-pdf", "image-convert", "image-compress", "video-convert", "pdf-to-text", "pdf-sign"];

/** The universal workspace: drop anything, see what can be done with it. */
export function Overview({ onSearch }: { onSearch: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [filter, setFilter] = useState<Category | "all">("all");
  const [recent] = useState(recentTools);
  const featured = (recent.length > 0 ? recent : POPULAR).slice(0, 8).flatMap((id) => getOperation(id) ?? []);
  const detected = useDetected(files);
  const jobs = useJobs();
  const addFiles = useCallback((added: File[]) => setFiles((current) => [...current, ...added]), []);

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
      return { format, files: group, specific: rankFor(specific, group.length), generic };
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
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-8 sm:py-12">
      <header className="mb-8 grid gap-4">
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-[40px] sm:leading-[1.1]">
          Tous vos fichiers, traités <span className="text-primary">sur votre appareil.</span>
        </h1>
        <p className="max-w-2xl text-base text-muted-foreground text-pretty sm:text-lg">
          PDF, images, vidéos, audio, archives : {OPERATIONS.length} outils gratuits qui tournent dans votre navigateur. Déposez un fichier, rohan propose quoi en faire.
        </p>
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm" aria-label="Engagements">
          {PROMISES.map(([Icon, text]) => (
            <li key={text} className="flex items-center gap-1.5"><Icon className="size-4 text-success" /> {text}</li>
          ))}
        </ul>
      </header>

      <Dropzone onFiles={addFiles} compact={files.length > 0} title={files.length > 0 ? "Ajouter des fichiers" : "Choisir des fichiers"} hint="PDF, vidéo, image, audio, archive, données…" />

      {files.length > 0 && (
        <section className="mt-6 grid gap-6" aria-label="Vos fichiers">
          <div className="flex items-center justify-between">
            <h2 className="caption">Vos fichiers</h2>
            <Button variant="ghost" size="sm" onClick={() => setFiles([])}>Tout retirer</Button>
          </div>
          <FileList files={files} onRemove={(index) => setFiles((current) => current.filter((_, other) => other !== index))} />

          {together.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-medium">
                Les {files.length} fichiers ensemble<span className="text-muted-foreground"> · {together.length} outils</span>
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
                  {group.files.length > 1 ? `${group.files.length} fichiers ${group.format.toUpperCase()}` : `Fichier ${group.format.toUpperCase()}`}
                </a>
                <span className="text-muted-foreground"> · {group.specific.length} outils</span>
              </h3>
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
                  Pas encore d'outil dédié aux fichiers {group.format.toUpperCase()}. Les outils pour tout fichier, plus bas, fonctionnent.
                </p>
              )}
            </div>
          ))}

          <div>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-medium"><Workflow className="size-4 text-muted-foreground" /> Chaînes d'outils</h3>
            <div className="flex flex-wrap gap-2">
              {workflows.map((workflow) => (
                <Button key={workflow.id} variant="outline" size="sm" onClick={() => openWith(workflow.id)} title={stepsSummary(workflow)}>
                  <Play /> {workflow.name}
                </Button>
              ))}
              <Button variant="ghost" size="sm" onClick={() => openWith(createWorkflow().id)}><Plus /> Enchaîner des outils sur ces fichiers</Button>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-medium">Pour tout fichier</h3>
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
          {jobs.length > 5 && <a href="/activite" className="mt-2 inline-block text-sm text-primary hover:underline">Les {jobs.length} tâches</a>}
        </div>
      )}

      {files.length === 0 && featured.length > 0 && (
        <section className="mt-12 grid gap-3" aria-label={recent.length > 0 ? "Récents" : "Populaires"}>
          <h2 className="caption">{recent.length > 0 ? "Vos outils récents" : "Les plus utilisés"}</h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {featured.map((operation) => <ToolCard key={operation.id} operation={operation} />)}
          </div>
        </section>
      )}

      <section className="mt-12 grid gap-4" aria-label="Tous les outils">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="caption">Tous les outils</h2>
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" asChild><a href={href({ page: "formats" })}><FileType /> Formats</a></Button>
            <Button variant="ghost" size="sm" asChild><a href={href({ page: "workflows" })}><Workflow /> Chaînes</a></Button>
            <Button variant="ghost" size="sm" onClick={onSearch}><Search /> Rechercher</Button>
          </div>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]" role="tablist" aria-label="Catégories">
          {[{ id: "all" as const, name: "Tout" }, ...CATEGORIES].map((category) => (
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
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-4">
          {(filter === "all" ? OPERATIONS : operationsIn(filter)).map((operation) => <ToolCard key={operation.id} operation={operation} />)}
        </div>
      </section>
    </div>
  );
}
