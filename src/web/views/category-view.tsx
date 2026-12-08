import { CATEGORIES, formatsIn, operationsIn } from "../../operations/registry";
import type { Category } from "../../operations/types";
import { CATEGORY_ICONS } from "../components/brand";
import { OperationRow } from "../components/operation-row";
import { FormatLinks } from "./format-view";
import { t } from "../../i18n";

export function CategoryView({ category }: { category: Category }) {
  const info = CATEGORIES.find((candidate) => candidate.id === category)!;
  const Icon = CATEGORY_ICONS[category];
  const operations = operationsIn(category);
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-8">
      <header className="mb-6 flex items-start gap-3">
        <Icon className="mt-1 size-5 text-muted-foreground" />
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{info.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{info.description}</p>
        </div>
        <span className="caption ml-auto mt-1.5 whitespace-nowrap">{t("{count} outils", { count: operations.length })}</span>
      </header>
      <div className="mb-6"><FormatLinks formats={formatsIn(category)} /></div>
      <div className="divide-y overflow-hidden rounded-lg border bg-card">
        {operations.map((operation) => (
          <OperationRow key={operation.id} operation={operation} />
        ))}
      </div>
    </div>
  );
}
