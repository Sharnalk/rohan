import { CornerDownLeft, Search } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { acceptsFormat, presetFor } from "../../operations/registry";
import { parseConversion, searchOperations } from "../../operations/search";
import type { Operation, Options } from "../../operations/types";
import { href, navigate } from "../router";
import { CATEGORY_ACCENTS, CATEGORY_ICONS } from "./brand";
import { msg, t } from "../../i18n";

/** Typed in the search: translated where shown, each language writes them as its users would. */
const EXAMPLES = [msg("pdf en png"), msg("compresser une vidéo"), msg("fusionner des pdf"), msg("excel en csv"), msg("extraire l'audio"), msg("mp4 en gif"), msg("signer un pdf"), msg("csv en excel")];

/** With files chosen, only the tools that take all of them. */
function fits(operation: Operation, formats: string[]): boolean {
  if (formats.length === 0) return true;
  return operation.kind === "file" && formats.every((format) => acceptsFormat(operation, format));
}

/**
 * "What do you want to do?": the main search of the home page. Understands tools, formats and conversions
 * ("pdf en png"); arrows and Enter pick a result. `formats` narrows it to the files already chosen.
 */
export function ToolSearch({ formats, onOpen }: { formats: string[]; onOpen: (operation: Operation, preset: Options) => void }) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [example, setExample] = useState(0);
  const results = useMemo(
    () => (query.trim() ? searchOperations(query).filter((operation) => fits(operation, formats)).slice(0, 8) : []),
    [query, formats],
  );

  useEffect(() => setActive(0), [results]);
  useEffect(() => {
    if (query) return;
    const timer = window.setInterval(() => setExample((index) => (index + 1) % EXAMPLES.length), 2600);
    return () => window.clearInterval(timer);
  }, [query]);

  // "pdf en png" opens the tool with PNG already chosen.
  const conversion = parseConversion(query);
  const choose = (operation: Operation) => onOpen(operation, conversion ? presetFor(operation, conversion.to) : {});
  const open = (operation: Operation) => {
    choose(operation);
    navigate({ page: "tool", id: operation.id });
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") setActive((index) => Math.min(index + 1, results.length - 1));
    else if (event.key === "ArrowUp") setActive((index) => Math.max(index - 1, 0));
    else if (event.key === "Enter" && results[active]) open(results[active]);
    else if (event.key === "Escape") setQuery("");
    else return;
    event.preventDefault();
  };

  return (
    <div className="relative">
      <div className="group flex h-14 items-center gap-3 rounded-xl border border-input bg-card/80 px-4 shadow-sm backdrop-blur transition-[border-color,box-shadow] focus-within:border-primary focus-within:shadow-[0_0_0_4px_color-mix(in_oklch,var(--primary)_18%,transparent),0_0_32px_-8px_var(--primary)]">
        <Search className="size-5 shrink-0 text-muted-foreground group-focus-within:text-primary" />
        <input
          type="search"
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={listId}
          aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
          aria-label={t("Que voulez-vous faire ?")}
          placeholder={t("Que voulez-vous faire ? « {example} »", { example: t(EXAMPLES[example]!) })}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground/80 [&::-webkit-search-cancel-button]:hidden"
        />
        {results.length > 0 && <CornerDownLeft className="size-4 shrink-0 text-muted-foreground max-sm:hidden" />}
      </div>

      {query.trim() !== "" && (
        <div className="mt-2 overflow-hidden rounded-xl border bg-popover shadow-lg">
          {results.length > 0 ? (
            <ul id={listId} role="listbox" aria-label={t("Outils")}>
              {results.map((operation, index) => {
                const Icon = CATEGORY_ICONS[operation.category];
                return (
                  <li key={operation.id} id={`${listId}-${index}`} role="option" aria-selected={index === active}>
                    <a
                      href={href({ page: "tool", id: operation.id })}
                      onClick={() => choose(operation)}
                      onMouseEnter={() => setActive(index)}
                      className={cn("flex items-center gap-3 px-4 py-2.5", index === active && "bg-accent")}
                    >
                      <span className={cn("grid size-8 shrink-0 place-items-center rounded-md", CATEGORY_ACCENTS[operation.category])}>
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{operation.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{operation.description}</span>
                      </span>
                      {operation.kind === "file" && (
                        <span className="caption shrink-0 max-sm:hidden">
                          {operation.inputs.includes("*") ? t("tout") : operation.inputs.slice(0, 3).join(" ")} → {operation.outputs.slice(0, 3).join(" ")}
                        </span>
                      )}
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-4 py-3 text-sm text-muted-foreground">
              {t(formats.length > 0 ? "Aucun outil pour « {query} » avec ces fichiers. Essayez « {a} » ou « {b} »." : "Aucun outil pour « {query} ». Essayez « {a} » ou « {b} ».", { query, a: t(EXAMPLES[0]!), b: t(EXAMPLES[1]!) })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
