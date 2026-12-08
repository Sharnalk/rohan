import { ArrowRight, Server } from "lucide-react";
import type { Operation } from "../../operations/types";
import { href } from "../router";
import { t } from "../../i18n";

function formats(list: string[]): string {
  if (list.includes("*")) return t("tout fichier");
  return list.length > 5 ? `${list.slice(0, 5).join(" ")} +${list.length - 5}` : list.join(" ");
}

/** One tool in a list: a link with what it does and which formats it reads and writes. */
export function OperationRow({ operation, onOpen }: { operation: Operation; onOpen?: () => void }) {
  return (
    <a
      href={href({ page: "tool", id: operation.id })}
      onClick={onOpen}
      className="group flex items-center gap-4 px-4 py-3 transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none"
    >
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-medium">
          {operation.name}
          {operation.kind === "file" && operation.runtime === "server" && (
            <span className="caption inline-flex items-center gap-1 rounded border px-1.5 py-px" title={t("Sur le serveur rohan : le fichier est envoyé")}>
              <Server className="size-3" /> {t("Serveur")}
            </span>
          )}
        </p>
        <p className="mt-0.5 line-clamp-1 text-[13px] text-muted-foreground">{operation.description}</p>
      </div>
      {operation.kind === "file" && (
        <p className="caption hidden shrink-0 lg:block">
          {formats(operation.inputs)} <span className="opacity-60">→</span> {formats(operation.outputs)}
        </p>
      )}
      <ArrowRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
    </a>
  );
}
