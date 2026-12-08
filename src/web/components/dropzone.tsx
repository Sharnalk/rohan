import { Upload } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { cn } from "@/lib/utils";
import { t } from "../../i18n";

/**
 * Drop files or pick them. Files dropped anywhere on the page land here too while it is shown,
 * so the browser never opens a dropped file instead of the tool.
 */
export function Dropzone({
  onFiles,
  accept,
  multiple = true,
  compact = false,
  title,
  hint,
  onDraggingChange,
}: {
  onFiles: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  compact?: boolean;
  title?: string;
  hint?: string;
  /** Told when a file is dragged over the page, and when it leaves or is dropped. */
  onDraggingChange?: (dragging: boolean) => void;
}) {
  const id = useId();
  const [dragging, setDragging] = useState(false);
  useEffect(() => onDraggingChange?.(dragging), [dragging, onDraggingChange]);

  useEffect(() => {
    const prevent = (event: DragEvent) => event.preventDefault();
    const drop = (event: DragEvent) => {
      event.preventDefault();
      setDragging(false);
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length > 0) onFiles(multiple ? files : files.slice(0, 1));
    };
    const enter = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setDragging(false);
    };
    window.addEventListener("dragover", prevent);
    window.addEventListener("drop", drop);
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    return () => {
      window.removeEventListener("dragover", prevent);
      window.removeEventListener("drop", drop);
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
    };
  }, [onFiles, multiple]);

  return (
    <label
      htmlFor={id}
      className={cn(
        "group flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-input bg-card/40 text-center transition-colors hover:border-primary/60 hover:bg-card focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30",
        compact ? "flex-row gap-3 px-4 py-3" : "px-6 py-9",
        dragging && "border-solid border-primary bg-primary/8 shadow-[0_0_40px_-12px_var(--primary)]",
      )}
    >
      <input
        id={id}
        type="file"
        className="sr-only"
        accept={accept}
        multiple={multiple}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // Reset so that picking the same file again still fires "change".
          event.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
      {compact ? (
        <>
          <Upload className="size-4 text-muted-foreground transition-colors group-hover:text-primary" />
          <span className="text-sm font-medium">{dragging ? t("Relâchez pour ajouter") : (title ?? t("Choisir des fichiers"))}</span>
          <span className="text-sm text-muted-foreground max-sm:hidden">{t("ou déposez-les ici")}</span>
        </>
      ) : (
        <>
          {/* The whole zone is the picker; this looks like its button, big enough for a thumb. */}
          <span className="inline-flex h-12 items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-6 text-base font-semibold text-primary transition-[transform,background-color] group-hover:scale-[1.02] group-hover:bg-primary group-hover:text-primary-foreground max-sm:w-full max-sm:justify-center">
            <Upload className="size-5" /> {dragging ? t("Relâchez pour ajouter") : (title ?? t("Choisir des fichiers"))}
          </span>
          <span className="text-sm text-muted-foreground">
            <span className="max-sm:hidden">{t("ou déposez-les ici")} · </span>
            {hint ?? t("tout type de fichier")}
          </span>
        </>
      )}
    </label>
  );
}
