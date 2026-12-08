import { FileType } from "lucide-react";
import { CATEGORIES, formatsIn, operationsFor } from "../../operations/registry";
import { CATEGORY_ICONS } from "../components/brand";
import { OperationRow } from "../components/operation-row";
import { href } from "../router";
import { t } from "../../i18n";

/** Every tool for one format (#/format/jpg): the ones made for it, then the ones that take any file. */
export function FormatView({ format }: { format: string }) {
  const { specific, generic } = operationsFor([format]);
  const name = format.toUpperCase();
  return (
    <div className="mx-auto grid max-w-4xl gap-6 px-4 py-8 sm:px-8">
      <header className="flex items-start gap-3">
        <FileType className="mt-1 size-5 text-muted-foreground" />
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{t("Fichiers {format}", { format: name })}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("Tous les outils qui ouvrent les fichiers {format}, dans votre navigateur sauf mention contraire.", { format: name })}</p>
        </div>
        <span className="caption ml-auto mt-1.5 whitespace-nowrap">{t("{count} outils", { count: specific.length })}</span>
      </header>
      <div className="divide-y overflow-hidden rounded-lg border bg-card">
        {specific.map((operation) => <OperationRow key={operation.id} operation={operation} />)}
      </div>
      <section className="grid gap-2">
        <h2 className="caption">{t("Aussi pour tout fichier")}</h2>
        <div className="divide-y overflow-hidden rounded-lg border bg-card">
          {generic.map((operation) => <OperationRow key={operation.id} operation={operation} />)}
        </div>
      </section>
    </div>
  );
}

/** #/formats: every format a tool opens, by category (a format can be in several). */
export function FormatsView() {
  return (
    <div className="mx-auto grid max-w-4xl gap-6 px-4 py-8 sm:px-8">
      <header className="flex items-start gap-3">
        <FileType className="mt-1 size-5 text-muted-foreground" />
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{t("Formats")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("Choisissez le type de votre fichier pour voir tous les outils qui l'ouvrent.")}</p>
        </div>
      </header>
      {CATEGORIES.map((category) => {
        const formats = formatsIn(category.id);
        if (formats.length === 0) return null;
        const Icon = CATEGORY_ICONS[category.id];
        return (
          <section key={category.id} className="grid gap-2">
            <h2 className="flex items-center gap-2 text-sm font-medium"><Icon className="size-4 text-muted-foreground" /> {category.name}</h2>
            <FormatLinks formats={formats} />
          </section>
        );
      })}
    </div>
  );
}

/** Links to the format pages, under a category title. */
export function FormatLinks({ formats }: { formats: string[] }) {
  if (formats.length === 0) return null;
  return (
    <nav aria-label={t("Formats")} className="flex flex-wrap gap-1.5">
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
