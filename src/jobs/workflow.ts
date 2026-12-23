import { getOperation } from "../operations/registry";
import { defaultOptions, type FileOperation, OperationError, type Options, type OutputFile, type RunContext, throwIfAborted } from "../operations/types";
import { checkJob, executeOperation } from "./queue";
import { t } from "../i18n";

/**
 * A workflow chains tools: each step takes the files the previous one produced
 * ("Resize image" → "Images to PDF"). Saved as a template and run on other files.
 */
export interface WorkflowStep {
  operationId: string;
  options: Options;
}

export interface Workflow {
  id: string;
  name: string;
  steps: WorkflowStep[];
}

/** Tools a workflow can use: file tools whose settings can be saved, without a required file (a certificate, subtitles…). */
export function chainable(operation: FileOperation): boolean {
  return !operation.needsEditor && !operation.fields.some((field) => field.kind === "file" && field.required);
}

/** Whether `operation` can take some of the formats the previous step produces. */
export function accepts(operation: FileOperation, previousOutputs: string[] | undefined): boolean {
  if (!previousOutputs || previousOutputs.includes("*") || operation.inputs.includes("*")) return true;
  return operation.inputs.some((format) => previousOutputs.includes(format));
}

function stepOperation(step: WorkflowStep, index: number): FileOperation {
  const operation = getOperation(step.operationId);
  if (operation?.kind !== "file") throw new OperationError(t("Étape {number} : cet outil n'existe plus.", { number: index + 1 }));
  return operation;
}

/**
 * Runs the steps one after the other. Each step keeps its own batching: "each" runs once per file, "all" once for every
 * file (merge). Each run is checked like a job of its own (number of files, real formats, options).
 */
export async function runWorkflow(
  steps: WorkflowStep[],
  files: File[],
  { signal, progress }: RunContext,
  execute = executeOperation,
): Promise<OutputFile[]> {
  if (steps.length === 0) throw new OperationError(t("Cette chaîne n'a aucune étape."));
  let current = files;
  let outputs: OutputFile[] = [];
  for (const [index, step] of steps.entries()) {
    const operation = stepOperation(step, index);
    const label = `${t("Étape {number}/{total}", { number: index + 1, total: steps.length })} · ${operation.name}`;
    const options = { ...defaultOptions(operation), ...step.options };
    const groups = operation.batch === "all" ? [current] : current.map((file) => [file]);
    outputs = [];
    for (const [run, group] of groups.entries()) {
      throwIfAborted(signal);
      const problem = await checkJob(operation, group, options);
      if (problem) throw new OperationError(`${label} : ${t(problem)}`);
      const report = (fraction: number | undefined, text?: string) =>
        progress((index + (run + (fraction ?? 0)) / groups.length) / steps.length, text ? `${label} · ${text}` : label);
      report(0);
      outputs.push(...(await execute(operation, group, options, signal, report)));
    }
    if (outputs.length === 0) throw new OperationError(`${label} : ${t("aucun fichier produit.")}`);
    current = outputs.map((output) => new File([output.blob], output.name, { type: output.blob.type }));
  }
  return outputs;
}

/** The workflow as one operation, so that the job queue runs it like any tool (progress, cancel, results). */
export function workflowOperation(workflow: Workflow): FileOperation {
  const first = workflow.steps[0] && getOperation(workflow.steps[0].operationId);
  const last = workflow.steps.at(-1) && getOperation(workflow.steps.at(-1)!.operationId);
  return {
    kind: "file",
    id: `workflow-${workflow.id}`,
    name: workflow.name,
    description: "",
    category: first?.category ?? "archives",
    aliases: [],
    fields: [],
    inputs: first?.kind === "file" ? first.inputs : ["*"],
    outputs: last?.kind === "file" ? last.outputs : ["*"],
    // Its steps go to their own runtime (a worker, the page, the server); the chain itself is light.
    runtime: "main",
    batch: "all",
    run: (files, _options, context) => runWorkflow(workflow.steps, files, context),
  };
}
