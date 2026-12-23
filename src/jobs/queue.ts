import { detectFile } from "../files/detect";
import { acceptsFormat } from "../operations/registry";
import { type FileOperation, isVisible, OperationError, type Options, type OutputFile } from "../operations/types";
import { getSettings } from "../settings";
import { runInWorker } from "./run-in-worker";
import { t } from "../i18n";

/**
 * The job queue shared by every tool: batches, progress, cancellation, results.
 * A job is one run of an operation on its input files. The UI only reads the jobs and calls add / cancel.
 *
 * Lifecycle: queued → processing → completed | failed | cancelled.
 * At most MAX_RUNNING jobs run at once, and only one of them in the page itself ("main" runtime: FFmpeg, OCR…),
 * because those engines are heavy on memory.
 */

export type JobState = "queued" | "processing" | "completed" | "failed" | "cancelled";

export interface Job {
  id: number;
  operationId: string;
  operationName: string;
  /** Jobs queued together (one click on Run) share it. */
  batch: number;
  runtime: FileOperation["runtime"];
  inputNames: string[];
  state: JobState;
  /** 0–1, or undefined while unknown. */
  progress?: number;
  label?: string;
  outputs: OutputFile[];
  error?: string;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
}

interface Task {
  operation: FileOperation;
  files: File[];
  options: Options;
  controller: AbortController;
}

const MAX_RUNNING = 2;
/** Progress events (FFmpeg sends dozens per second) are applied at most this often. */
const PROGRESS_INTERVAL_MS = 120;

export class JobQueue {
  private jobs: Job[] = [];
  private tasks = new Map<number, Task>();
  private listeners = new Set<() => void>();
  private nextId = 1;
  private nextBatch = 1;

  constructor(private readonly execute = executeOperation) {}

  /** The jobs, newest first. A new array on every change (for React's useSyncExternalStore). */
  getJobs = (): Job[] => this.jobs;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Queues the operation: one job per file ("each"), or one job for all of them ("all"). */
  add(operation: FileOperation, files: File[], options: Options): Job[] {
    const groups = operation.batch === "all" ? [files] : files.map((file) => [file]);
    const batch = this.nextBatch++;
    const added = groups.map((group) => {
      const job: Job = {
        id: this.nextId++,
        operationId: operation.id,
        operationName: operation.name,
        batch,
        runtime: operation.runtime,
        inputNames: group.map((file) => file.name),
        state: "queued",
        outputs: [],
        createdAt: Date.now(),
      };
      this.tasks.set(job.id, { operation, files: group, options: { ...options }, controller: new AbortController() });
      return job;
    });
    this.jobs = [...added.reverse(), ...this.jobs];
    this.emit();
    this.pump();
    return added;
  }

  cancel(id: number): void {
    const job = this.jobs.find((candidate) => candidate.id === id);
    if (!job || (job.state !== "queued" && job.state !== "processing")) return;
    this.tasks.get(id)?.controller.abort();
    if (job.state === "queued") this.finish(id, { state: "cancelled" });
  }

  /** Forgets the finished jobs (their results are freed). */
  clearFinished(): void {
    this.jobs = this.jobs.filter((job) => job.state === "queued" || job.state === "processing");
    this.emit();
  }

  remove(id: number): void {
    this.cancel(id);
    this.jobs = this.jobs.filter((job) => job.id !== id);
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private update(id: number, change: Partial<Job>): void {
    this.jobs = this.jobs.map((job) => (job.id === id ? { ...job, ...change } : job));
    this.emit();
  }

  private finish(id: number, change: Partial<Job>): void {
    this.tasks.delete(id);
    this.update(id, { ...change, finishedAt: Date.now(), label: undefined });
    this.pump();
  }

  /** Starts queued jobs, oldest first, within the limits. */
  private pump(): void {
    const running = this.jobs.filter((job) => job.state === "processing");
    let mainBusy = running.some((job) => job.runtime === "main");
    let free = MAX_RUNNING - running.length;
    for (const job of [...this.jobs].reverse()) {
      if (free <= 0) break;
      if (job.state !== "queued") continue;
      if (job.runtime === "main" && mainBusy) continue;
      if (job.runtime === "main") mainBusy = true;
      free--;
      void this.start(job.id);
    }
  }

  private async start(id: number): Promise<void> {
    const task = this.tasks.get(id);
    if (!task) return;
    this.update(id, { state: "processing", startedAt: Date.now(), progress: undefined });

    let lastProgress = 0;
    let lastLabel: string | undefined;
    const progress = (fraction: number | undefined, label?: string) => {
      const now = Date.now();
      if (label === lastLabel && now - lastProgress < PROGRESS_INTERVAL_MS) return;
      lastProgress = now;
      lastLabel = label;
      this.update(id, { progress: fraction, label });
    };

    try {
      const outputs = await this.execute(task.operation, task.files, task.options, task.controller.signal, progress);
      if (task.controller.signal.aborted) throw new DOMException("Cancelled", "AbortError");
      if (outputs.length === 0) throw new OperationError("L'outil n'a produit aucun fichier.");
      this.finish(id, { state: "completed", outputs, progress: 1 });
    } catch (error) {
      if (task.controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        this.finish(id, { state: "cancelled" });
      } else {
        this.finish(id, { state: "failed", error: describeError(error) });
      }
    }
  }
}

/** The message shown to the user. Unexpected errors are logged with their stack for debugging. */
export function describeError(error: unknown): string {
  if (error instanceof OperationError) return error.message;
  console.error(error);
  const message = error instanceof Error ? error.message : String(error);
  return message ? `${t("Erreur inattendue :")} ${message}` : t("Erreur inattendue.");
}

export async function executeOperation(
  operation: FileOperation,
  files: File[],
  options: Options,
  signal: AbortSignal,
  progress: (fraction: number | undefined, label?: string) => void,
): Promise<OutputFile[]> {
  if (operation.runtime === "worker") return runInWorker(operation.id, files, options, signal, progress);
  if (operation.runtime === "server" && !getSettings().allowServer) {
    throw new OperationError("Le traitement sur le serveur est désactivé : autorisez-le pour utiliser cet outil.");
  }
  return operation.run(files, options, { signal, progress });
}

/**
 * Checks a job before it is queued: number of files, their real format (from their content),
 * required options, and the operation's own checks. Returns the problem, or undefined when ready.
 */
export async function checkJob(operation: FileOperation, files: File[], options: Options): Promise<string | undefined> {
  if (files.length === 0) return t("Ajoutez un fichier.");
  if (operation.minFiles && files.length < operation.minFiles) return `Ajoutez au moins ${operation.minFiles} fichiers.`;
  if (operation.maxFiles && files.length > operation.maxFiles) {
    return operation.maxFiles === 1 ? t("Cet outil prend un fichier à la fois.") : t("Cet outil prend {count} fichiers au maximum.", { count: operation.maxFiles });
  }
  for (const file of files) {
    const { format } = await detectFile(file);
    if (!acceptsFormat(operation, format)) return `${file.name} is a ${format.toUpperCase()} file: this tool takes ${operation.inputs.join(", ").toUpperCase()}.`;
  }
  for (const field of operation.fields) {
    if (field.kind === "file" && field.required && isVisible(field, options) && !(options[field.key] instanceof File)) return t("Choisissez : {field}.", { field: field.label.toLowerCase() });
  }
  return operation.validate?.(files, options);
}

/** The queue of this page. */
export const jobQueue = new JobQueue();
