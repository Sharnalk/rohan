import { Server } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Operation } from "../../operations/types";
import { href } from "../router";
import { CATEGORY_ACCENTS, CATEGORY_ICONS } from "./brand";
import { t } from "../../i18n";

/** A tool as a card: the catalog of the home page. */
export function ToolCard({ operation }: { operation: Operation }) {
  const Icon = CATEGORY_ICONS[operation.category];
  return (
    <a
      href={href({ page: "tool", id: operation.id })}
      className="group grid content-start gap-3 rounded-xl border bg-card p-3 sm:p-4 transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
    >
      <span className="flex items-start justify-between">
        <span className={cn("grid size-10 place-items-center rounded-lg", CATEGORY_ACCENTS[operation.category])}>
          <Icon className="size-5" />
        </span>
        {operation.kind === "file" && operation.runtime === "server" && (
          <Server className="size-3.5 text-muted-foreground" aria-label={t("Sur le serveur")} />
        )}
      </span>
      <span className="grid gap-1">
        <span className="font-semibold leading-snug group-hover:text-primary">{operation.name}</span>
        <span className="line-clamp-2 text-sm text-muted-foreground max-sm:hidden">{operation.description}</span>
      </span>
    </a>
  );
}
