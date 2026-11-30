import { FileType, Play, Plus, Search, ShieldCheck, Workflow } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { CATEGORIES, operationsFor, operationsIn } from "../../operations/registry";
import { rememberTool } from "../../operations/search";
import { CATEGORY_ICONS } from "../components/brand";
import { Dropzone } from "../components/dropzone";
import { FileList } from "../components/file-list";
import { JobList } from "../components/job-list";
import { OperationRow } from "../components/operation-row";
import { accepts } from "../../jobs/workflow";
import { getOperation, rankFor } from "../../operations/registry";
import { href, navigate } from "../router";
import { setHandoffFiles, useDetected, useJobs } from "../state";
import { createWorkflow, useWorkflows } from "../workflows";
import { stepsSummary } from "./workflow-view";

/** The universal workspace: drop anything, see what can be done with it. */
export function Overview({ onSearch }: { onSearch: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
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
      <header className="mb-8">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">Drop a file. Pick what to do.</h1>
        <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
          <ShieldCheck className="size-4 text-success" />
          Files are processed in your browser. Nothing is uploaded, unless a tool says so and you agree.
        </p>
      </header>

      <Dropzone onFiles={addFiles} compact={files.length > 0} title={files.length > 0 ? "Ajouter des fichiers" : "Choisir des fichiers"} hint="PDF, vidéo, image, audio, archive, données…" />

      {files.length > 0 && (
        <section className="mt-6 grid gap-6" aria-label="Your files">
          <div className="flex items-center justify-between">
            <h2 className="caption">Your files</h2>
            <Button variant="ghost" size="sm" onClick={() => setFiles([])}>Clear</Button>
          </div>
          <FileList files={files} onRemove={(index) => setFiles((current) => current.filter((_, other) => other !== index))} />

          {together.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-medium">
                All {files.length} files together<span className="text-muted-foreground"> · {together.length} tools</span>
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
                  {group.files.length > 1 ? `${group.files.length} ${group.format.toUpperCase()} files` : `${group.format.toUpperCase()} file`}
                </a>
                <span className="text-muted-foreground"> · {group.specific.length} tools</span>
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
                  No dedicated tool for {group.format.toUpperCase()} files yet. The tools for any file below still work.
                </p>
              )}
            </div>
          ))}

          <div>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-medium"><Workflow className="size-4 text-muted-foreground" /> Workflows</h3>
            <div className="flex flex-wrap gap-2">
              {workflows.map((workflow) => (
                <Button key={workflow.id} variant="outline" size="sm" onClick={() => openWith(workflow.id)} title={stepsSummary(workflow)}>
                  <Play /> {workflow.name}
                </Button>
              ))}
              <Button variant="ghost" size="sm" onClick={() => openWith(createWorkflow().id)}><Plus /> Chain tools on these files</Button>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-medium">For any file</h3>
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
          {jobs.length > 5 && <a href="#/activity" className="mt-2 inline-block text-sm text-primary hover:underline">All {jobs.length} jobs</a>}
        </div>
      )}

      <section className="mt-12" aria-label="All tools">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="caption">All tools</h2>
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" asChild><a href={href({ page: "formats" })}><FileType /> Formats</a></Button>
            <Button variant="ghost" size="sm" asChild><a href={href({ page: "workflows" })}><Workflow /> Workflows</a></Button>
            <Button variant="ghost" size="sm" onClick={onSearch}><Search /> Search</Button>
          </div>
        </div>
        <div className="grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {CATEGORIES.map((category) => {
            const Icon = CATEGORY_ICONS[category.id];
            return (
              <div key={category.id}>
                <a href={href({ page: "category", category: category.id })} className="mb-2 flex items-center gap-2 text-sm font-medium hover:text-primary">
                  <Icon className="size-4 text-muted-foreground" /> {category.name}
                </a>
                <ul className="grid gap-0.5 border-l pl-3">
                  {operationsIn(category.id).map((operation) => (
                    <li key={operation.id}>
                      <a href={href({ page: "tool", id: operation.id })} className="block truncate py-0.5 text-[13px] text-muted-foreground hover:text-foreground">
                        {operation.name}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
