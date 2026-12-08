import { useEffect, useState } from "react";
import { METADATA_KEYS, readPdfMetadata } from "../../operations/documents/pdf-metadata";
import type { EditorProps } from ".";
import { t } from "../../i18n";

/** Reads the current metadata of the first PDF and puts it in the form, to be edited. */
export function PdfMetadataEditor({ files, setOption }: EditorProps) {
  const file = files[0];
  const [current, setCurrent] = useState<Record<string, string>>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!file) return;
    let alive = true;
    setError(undefined);
    void readPdfMetadata(file)
      .then((metadata) => {
        if (!alive) return;
        setCurrent(metadata);
        for (const key of METADATA_KEYS) setOption(key, metadata[key] ?? "");
      })
      .catch((caught: unknown) => alive && setError(caught instanceof Error ? caught.message : String(caught)));
    return () => {
      alive = false;
    };
  }, [file, setOption]);

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!current) return <p className="caption">{t("Lecture des métadonnées…")}</p>;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 rounded-lg border bg-card p-4 text-sm">
      {Object.entries(current).map(([key, value]) => (
        <div key={key} className="contents">
          <dt className="caption pt-0.5">{key}</dt>
          <dd className="min-w-0 truncate">{value || <span className="text-muted-foreground">—</span>}</dd>
        </div>
      ))}
      {files.length > 1 && <p className="col-span-2 mt-2 text-xs text-muted-foreground">Valeurs de {file!.name}. Celles ci-dessous s'appliquent à tous les fichiers.</p>}
    </dl>
  );
}
