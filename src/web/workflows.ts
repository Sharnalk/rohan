import { useSyncExternalStore } from "react";
import type { Workflow, WorkflowStep } from "../jobs/workflow";
import { t } from "../i18n";

/** Saved workflows, in this browser only (localStorage). */
const KEY = "rohan-workflows";

function load(): Workflow[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? (saved as Workflow[]) : [];
  } catch {
    return [];
  }
}

let workflows = load();
const listeners = new Set<() => void>();

function commit(next: Workflow[]): void {
  workflows = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage blocked or full: kept for this visit only.
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useWorkflows(): Workflow[] {
  return useSyncExternalStore(subscribe, () => workflows);
}

export function saveWorkflow(workflow: Workflow): void {
  const exists = workflows.some((other) => other.id === workflow.id);
  commit(exists ? workflows.map((other) => (other.id === workflow.id ? workflow : other)) : [...workflows, workflow]);
}

export function deleteWorkflow(id: string): void {
  commit(workflows.filter((workflow) => workflow.id !== id));
}

export function createWorkflow(steps: WorkflowStep[] = []): Workflow {
  const workflow = { id: crypto.randomUUID().slice(0, 8), name: t("Chaîne {number}", { number: workflows.length + 1 }), steps };
  saveWorkflow(workflow);
  return workflow;
}
