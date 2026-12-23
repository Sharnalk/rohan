import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { type FormValues, readFormValues } from "../../operations/documents/pdf-form";
import { assertNotSigned, loadPdf } from "../../operations/documents/pdf-lib";
import type { Zone } from "../../operations/zones";
import { t } from "../../i18n";
import { PdfPageView, toZone, usePdf, zoneStyle } from "../components/pdf-page-view";
import type { EditorProps } from ".";

interface Widget {
  name: string;
  label: string;
  kind: "text" | "multiline" | "tick" | "choice";
  isRadio: boolean;
  /** The object of the field in the PDF: the answer when a box or a radio button is ticked. */
  id: string;
  choices: string[];
  initial: string;
  maxLength?: number;
  zone: Zone;
}

/** The form fields of a page become real fields, laid over its picture. */
export function PdfFormEditor({ files, options, setOption }: EditorProps) {
  const { pdf, error } = usePdf(files[0]);
  const [page, setPage] = useState(1);
  const [widgets, setWidgets] = useState<Widget[]>();
  const [hasFields, setHasFields] = useState(true);
  const [problem, setProblem] = useState<string>();
  const values = readFormValues(options);
  const setValue = (name: string, value: string) => setOption("values", JSON.stringify({ ...values, [name]: value } satisfies FormValues));

  useEffect(() => {
    if (!pdf) return;
    let alive = true;
    void (async () => {
      try {
        // Said now rather than after the work is done.
        assertNotSigned(new Uint8Array(await files[0]!.arrayBuffer()));
        const doc = await loadPdf(files[0]!, files[0]!.name);
        if (!alive) return;
        setHasFields(doc.getForm().getFields().length > 0);
        setProblem(undefined);
      } catch (caught) {
        if (alive) setProblem(caught instanceof Error ? t(caught.message) : String(caught));
      }
    })();
    return () => {
      alive = false;
    };
  }, [pdf]);

  useEffect(() => {
    if (!pdf) return;
    let alive = true;
    setWidgets(undefined);
    void (async () => {
      const pdfPage = await pdf.getPage(page);
      const viewport = pdfPage.getViewport({ scale: 1 });
      const annotations = await pdfPage.getAnnotations();
      const found = annotations.flatMap((annotation: any): Widget[] => {
        if (annotation.subtype !== "Widget" || annotation.readOnly || annotation.hidden || annotation.pushButton || !["Tx", "Btn", "Ch"].includes(annotation.fieldType)) return [];
        const [x1, y1, x2, y2] = annotation.rect as [number, number, number, number];
        const isTick = annotation.fieldType === "Btn";
        const isRadio = Boolean(annotation.radioButton);
        const initial = Array.isArray(annotation.fieldValue) ? annotation.fieldValue[0] : annotation.fieldValue;
        return [{
          name: annotation.fieldName,
          label: annotation.alternativeText || annotation.fieldName,
          kind: isTick ? "tick" : annotation.fieldType === "Ch" ? "choice" : annotation.multiLine ? "multiline" : "text",
          isRadio,
          id: annotation.id,
          choices: (annotation.options ?? []).map((choice: { displayValue: string }) => choice.displayValue),
          initial: isTick ? (initial === (isRadio ? annotation.buttonValue : annotation.exportValue) ? annotation.id : "") : (initial ?? ""),
          maxLength: annotation.maxLen || undefined,
          zone: toZone({ x: x1, y: y1, width: x2 - x1, height: y2 - y1 }, viewport),
        }];
      });
      if (alive) setWidgets(found);
    })();
    return () => {
      alive = false;
    };
  }, [pdf, page]);

  if (error || problem) return <p className="text-sm text-destructive" role="alert">{error ?? problem}</p>;
  if (!hasFields) {
    return <p className="rounded-lg border border-dashed px-4 py-3 text-sm">{t("Ce PDF n'a pas de champ à remplir. Utilisez « Ajouter du texte, une image ou une signature ».")}</p>;
  }
  if (!pdf) return null;
  return (
    <div className="grid gap-3 rounded-lg border bg-card p-4">
      <h2 className="caption">{t("Remplissez directement sur la page")}</h2>
      <PdfPageView pdf={pdf} page={page} onPage={setPage}>
        {widgets?.map((widget, index) => (
          <FieldInput key={`${page}-${index}`} widget={widget} value={values[widget.name] ?? widget.initial} onChange={(value) => setValue(widget.name, value)} />
        ))}
      </PdfPageView>
    </div>
  );
}

/** Opaque, so that the answer already printed in the picture does not show through. */
const FIELD_CLASS = "absolute min-w-0 border border-violet-400 bg-violet-50 px-0.5 text-black outline-none focus:z-10 focus:ring-2 focus:ring-violet-500";

function FieldInput({ widget, value, onChange }: { widget: Widget; value: string; onChange: (value: string) => void }) {
  const common = { "aria-label": widget.label, title: widget.label, style: zoneStyle(widget.zone) };
  if (widget.kind === "tick") {
    const isTicked = value === widget.id;
    return (
      <button
        type="button"
        role={widget.isRadio ? "radio" : "checkbox"}
        aria-checked={isTicked}
        {...common}
        onClick={() => onChange(isTicked ? "" : widget.id)}
        className={cn(FIELD_CLASS, "grid cursor-pointer place-items-center text-[clamp(8px,1.6vw,14px)] leading-none font-bold", widget.isRadio && "rounded-full")}
      >
        {isTicked && (widget.isRadio ? "●" : "✕")}
      </button>
    );
  }
  const textSize = "text-[clamp(8px,1.5vw,13px)]";
  if (widget.kind === "choice") {
    return (
      <select {...common} value={value} onChange={(event) => onChange(event.target.value)} className={cn(FIELD_CLASS, textSize)}>
        <option value="" />
        {widget.choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
      </select>
    );
  }
  if (widget.kind === "multiline") {
    return <textarea {...common} value={value} maxLength={widget.maxLength} onChange={(event) => onChange(event.target.value)} className={cn(FIELD_CLASS, textSize, "resize-none")} />;
  }
  return <input type="text" {...common} value={value} maxLength={widget.maxLength} onChange={(event) => onChange(event.target.value)} className={cn(FIELD_CLASS, textSize)} />;
}
