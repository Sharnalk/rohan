import { Upload } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Drop files or pick them. Files dropped anywhere on the page land here too while it is shown,
 * so the browser never opens a dropped file instead of the tool.
 */
export function Dropzone({
  onFiles,
  accept,
  multiple = true,
  compact = false,
  title = "Choisir des fichiers",
  hint,
}: {
  onFiles: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  compact?: boolean;
  title?: string;
  hint?: string;
}) {
  const id = useId();
  const [dragging, setDragging] = useState(false);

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
        "group flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-input bg-card/40 text-center transition-colors hover:border-primary/60 hover:bg-card focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30",
        compact ? "flex-row gap-3 px-4 py-3" : "px-6 py-12",
        dragging && "border-primary bg-primary/5",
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
          <span className="text-sm font-medium">{dragging ? "Relâchez pour ajouter" : title}</span>
          <span className="text-sm text-muted-foreground max-sm:hidden">ou déposez-les ici</span>
        </>
      ) : (
        <>
          {/* The whole zone is the picker; this looks like its button, big enough for a thumb. */}
          <span className="inline-flex h-12 items-center gap-2 rounded-lg bg-primary px-6 text-base font-semibold text-primary-foreground shadow-sm transition-transform group-hover:scale-[1.02] max-sm:w-full max-sm:justify-center">
            <Upload className="size-5" /> {dragging ? "Relâchez pour ajouter" : title}
          </span>
          <span className="text-sm text-muted-foreground">
            <span className="max-sm:hidden">ou déposez-les ici · </span>
            {hint ?? "tout type de fichier"}
          </span>
        </>
      )}
    </label>
  );
}
