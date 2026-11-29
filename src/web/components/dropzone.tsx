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
  title = "Drop files here",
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
      <Upload className={cn("text-muted-foreground transition-colors group-hover:text-primary", compact ? "size-4" : "size-6")} />
      <span className={cn("font-medium", compact ? "text-sm" : "text-base")}>{dragging ? "Release to add" : title}</span>
      {!compact && <span className="text-sm text-muted-foreground">or click to browse · {hint ?? "any file, any size"}</span>}
      {compact && <span className="text-sm text-muted-foreground">or click to browse</span>}
    </label>
  );
}
