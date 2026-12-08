import { useEffect, useMemo, useState } from "react";
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { CATEGORIES } from "../../operations/registry";
import { recentTools, searchOperations } from "../../operations/search";
import { navigate } from "../router";
import { CATEGORY_ICONS } from "./brand";
import { t } from "../../i18n";

/** ⌘K / Ctrl+K from anywhere: search every tool by name, alias, category or "x to y". */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [query, setQuery] = useState("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const recent = useMemo(() => (open ? recentTools() : []), [open]);
  // Our own ranking: cmdk's filter is turned off (shouldFilter={false}).
  const results = useMemo(() => searchOperations(query, recent).slice(0, 40), [query, recent]);
  const recentResults = query ? [] : results.filter((operation) => recent.includes(operation.id));
  const otherResults = query ? results : results.filter((operation) => !recent.includes(operation.id));

  const open_ = (id: string) => {
    onOpenChange(false);
    navigate({ page: "tool", id });
  };

  const item = (operation: (typeof results)[number]) => {
    const Icon = CATEGORY_ICONS[operation.category];
    return (
      <CommandItem key={operation.id} value={operation.id} onSelect={() => open_(operation.id)} className="gap-3">
        <Icon className="text-muted-foreground" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">{operation.name}</span>
          <span className="truncate text-xs text-muted-foreground">{operation.description}</span>
        </span>
        <span className="caption shrink-0">{CATEGORIES.find((category) => category.id === operation.category)?.name}</span>
      </CommandItem>
    );
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title={t("Rechercher un outil")} description={t("Tapez un outil, un format ou une conversion comme « mp4 en webm ».")}>
      <Command shouldFilter={false}>
        <CommandInput placeholder={t("Rechercher : compresser pdf, mp4 en webm, json…")} value={query} onValueChange={setQuery} />
        <CommandList className="max-h-[420px]">
          <CommandEmpty>{t("Aucun outil ne correspond à « {query} ».", { query })}</CommandEmpty>
          {recentResults.length > 0 && <CommandGroup heading={t("Récents")}>{recentResults.map(item)}</CommandGroup>}
          {otherResults.length > 0 && <CommandGroup heading={query ? t("Outils") : t("Tous les outils")}>{otherResults.map(item)}</CommandGroup>}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
