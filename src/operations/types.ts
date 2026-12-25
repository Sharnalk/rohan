/**
 * The contract every tool of rohan follows. An operation is pure logic: it knows nothing about React.
 * The UI reads its description (fields, formats) to build the page, and the job queue runs it.
 */

export type Category = "documents" | "video" | "images" | "audio" | "data" | "system" | "archives";

/**
 * Where an operation runs:
 * - "worker": in a Web Worker of this page. The page stays responsive, cancelling stops it at once.
 * - "main": in the page itself, for engines that need the DOM or run their own worker (pdf.js, Tesseract, FFmpeg).
 * - "server": on the rohan processing server (server/). The file leaves the browser: the UI says so and
 *   asks for consent first (see src/settings.ts).
 */
export type Runtime = "worker" | "main" | "server";

interface BaseField {
  key: string;
  label: string;
  help?: string;
  /** Shown only when other options have one of these values: { kind: "text" }, { level: ["B-T", "B-LT"] }. */
  visibleWhen?: Record<string, string | string[]>;
}

export type Field =
  | (BaseField & { kind: "select"; default: string; choices: { value: string; label: string }[] })
  | (BaseField & { kind: "number"; default: number; min?: number; max?: number; step?: number; unit?: string; /** Needs min and max. */ slider?: boolean })
  | (BaseField & { kind: "text"; default: string; placeholder?: string; secret?: boolean; multiline?: boolean })
  | (BaseField & { kind: "boolean"; default: boolean })
  | (BaseField & { kind: "file"; accept: string; required?: boolean });

export type OptionValue = string | number | boolean | File | undefined;
export type Options = Record<string, OptionValue>;

export interface OutputFile {
  name: string;
  blob: Blob;
}

export interface RunContext {
  signal: AbortSignal;
  /** `fraction` between 0 and 1, or undefined when the progress is unknown. */
  progress(fraction: number | undefined, label?: string): void;
}

/** An error whose message is meant for the user (no stack, no internal detail). */
export class OperationError extends Error {
  override name = "OperationError";
}

interface BaseOperation {
  /** Unique, stable: used in URLs ("#/op/pdf-merge") and by the server API. */
  id: string;
  name: string;
  description: string;
  category: Category;
  /** Other names people type in the search: "combine pdf", "join". */
  aliases: string[];
  fields: Field[];
}

export interface FileOperation extends BaseOperation {
  kind: "file";
  /** Accepted input formats, as canonical extensions (see src/files/detect.ts). */
  inputs: string[];
  /** Formats it can produce, for the search ("mp4 to webm") and the catalog. */
  outputs: string[];
  runtime: Runtime;
  /**
   * "each": one job per file (convert 20 images = 20 jobs).
   * "all": one job for all the files, in the order of the list (merge).
   */
  batch: "each" | "all";
  minFiles?: number;
  maxFiles?: number;
  /** Set when the settings are made on the file itself (zones, answers…): it cannot be a step of a workflow. */
  needsEditor?: boolean;
  /** Checks the options before the job is queued. Returns the problem, or undefined when ready. */
  validate?(files: File[], options: Options): string | undefined;
  run(files: File[], options: Options, context: RunContext): Promise<OutputFile[]>;
}

/** A tool that turns text into text, instantly, as the user types: formatters, encoders… */
export interface TextOperation extends BaseOperation {
  kind: "text";
  inputLabel: string;
  /** Set for tools that compare two texts (diff). */
  secondInputLabel?: string;
  /** How the UI shows the result: "diff" colours the added and removed lines, "svg" draws the picture. */
  outputSyntax?: "diff" | "svg";
  /** File name used when the result is downloaded. */
  outputName(options: Options): string;
  run(input: string, options: Options, second?: string): Promise<string>;
}

export type Operation = FileOperation | TextOperation;

/** Whether a field applies, given the other options (see visibleWhen). */
export function isVisible(field: Field, options: Options): boolean {
  return Object.entries(field.visibleWhen ?? {}).every(([key, value]) => [value].flat().includes(String(options[key])));
}

/** Default value of every field: the starting options of an operation. */
export function defaultOptions(operation: Operation): Options {
  const options: Options = {};
  for (const field of operation.fields) options[field.key] = field.kind === "file" ? undefined : field.default;
  return options;
}

/** Typed readers: options come from forms, so their type is checked where they are used. */
export function stringOption(options: Options, key: string): string {
  const value = options[key];
  return typeof value === "string" ? value : value === undefined ? "" : String(value);
}

export function numberOption(options: Options, key: string): number {
  const value = Number(options[key]);
  if (!Number.isFinite(value)) throw new OperationError(`« ${key} » doit être un nombre.`);
  return value;
}

export function booleanOption(options: Options, key: string): boolean {
  return options[key] === true;
}

export function fileOption(options: Options, key: string): File | undefined {
  const value = options[key];
  return value instanceof File ? value : undefined;
}

export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
}
