import { FileType } from "lucide-react";
import { operationsFor } from "../../operations/registry";
import { OperationRow } from "../components/operation-row";
import { href } from "../router";

/** Every tool for one format (#/format/jpg): the ones made for it, then the ones that take any file. */
export function FormatView({ format }: { format: string }) {
  const { specific, generic } = operationsFor([format]);
  const name = format.toUpperCase();
  return (
    <div className="mx-auto grid max-w-4xl gap-6 px-4 py-8 sm:px-8">
      <header className="flex items-start gap-3">
        <FileType className="mt-1 size-5 text-muted-foreground" />
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{name} files</h1>
          <p className="mt-1 text-sm text-muted-foreground">Every tool that opens {name} files, in your browser unless marked.</p>
        </div>
        <span className="caption ml-auto mt-1.5 whitespace-nowrap">{specific.length} tools</span>
      </header>
      <div className="divide-y overflow-hidden rounded-lg border bg-card">
        {specific.map((operation) => <OperationRow key={operation.id} operation={operation} />)}
      </div>
      <section className="grid gap-2">
        <h2 className="caption">Also for any file</h2>
        <div className="divide-y overflow-hidden rounded-lg border bg-card">
          {generic.map((operation) => <OperationRow key={operation.id} operation={operation} />)}
        </div>
      </section>
    </div>
  );
}

/** Links to the format pages, under a category title. */
export function FormatLinks({ formats }: { formats: string[] }) {
  if (formats.length === 0) return null;
  return (
    <nav aria-label="Formats" className="mb-6 flex flex-wrap gap-1.5">
      {formats.map((format) => (
        <a
          key={format}
          href={href({ page: "format", format })}
          className="rounded-md border bg-card px-2 py-0.5 font-mono text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
        >
          {format.toUpperCase()}
        </a>
      ))}
    </nav>
  );
}
