import { ArrowUpRight, Server } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Operation } from "../../operations/types";
import { href } from "../router";
import { CATEGORY_ACCENTS, CATEGORY_ICONS } from "./brand";
import { t } from "../../i18n";

/** "PDF → PNG JPG WEBP": what a tool takes and gives, shortened. */
function formatsOf(operation: Operation): string {
  if (operation.kind === "text") return t("texte");
  const short = (formats: string[]) => {
    if (formats.includes("*")) return "*";
    return formats.slice(0, 3).join(" ").toUpperCase() + (formats.length > 3 ? " …" : "");
  };
  return `${short(operation.inputs)} → ${short(operation.outputs)}`;
}

/** A tool as a line of the index on the home page: number, name, formats; a highlight sweeps in on hover. */
export function ToolRow({ operation, index }: { operation: Operation; index: number }) {
  const Icon = CATEGORY_ICONS[operation.category];
  return (
    <a
      href={href({ page: "tool", id: operation.id })}
      className="tool-row group grid grid-cols-[2rem_auto_1fr_auto] items-center gap-3 border-b px-2 py-3 focus-visible:outline-none"
    >
      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{String(index + 1).padStart(2, "0")}</span>
      <span className={cn("grid size-8 place-items-center rounded-md", CATEGORY_ACCENTS[operation.category])}>
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 transition-transform duration-300 group-hover:translate-x-1 rtl:group-hover:-translate-x-1">
        <span className="flex items-center gap-1.5 font-medium leading-snug group-hover:text-primary">
          {operation.name}
          {operation.kind === "file" && operation.runtime === "server" && (
            <Server className="size-3 text-muted-foreground" aria-label={t("Sur le serveur")} />
          )}
        </span>
        <span className="block truncate font-mono text-[11px] tracking-wide text-muted-foreground">{formatsOf(operation)}</span>
      </span>
      <ArrowUpRight className="size-4 text-muted-foreground transition-[translate,color] duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary rtl:-scale-x-100" />
    </a>
  );
}
