import { FileUp, LoaderCircle, MonitorSmartphone, RotateCcw } from "lucide-react";
import type { PageViewport } from "pdfjs-dist/legacy/build/pdf.mjs";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { readEdits, readFonts } from "../../operations/documents/pdf-edit";
import { assertNotSigned } from "../../operations/documents/pdf-lib";
import { OperationError } from "../../operations/types";
import { fontNameOf, isSameFont, type PdfTextEditor, type TextEdit, type TextSegment } from "../../pdf/edit-text";
import { t } from "../../i18n";
import { PdfPageView, toZone, usePdf, zoneStyle } from "../components/pdf-page-view";
import type { EditorProps } from ".";

/** Chromium only (Chrome, Edge): the fonts installed on the computer, after the user allows it. */
type FontAccess = { queryLocalFonts?: (options: { postscriptNames?: string[] }) => Promise<{ postscriptName: string; blob: () => Promise<Blob> }[]> };

/** Click a text of the page, type the new one. The page shown is the real result, drawn again after each change. */
export function PdfTextEditorView({ files, options, setOption }: EditorProps) {
  const file = files[0]!;
  const { pdf, error } = usePdf(file);
  const [editor, setEditor] = useState<PdfTextEditor>();
  const [page, setPage] = useState(1);
  const [content, setContent] = useState<{ page: number; segments: TextSegment[]; viewport: PageViewport }>();
  const [selected, setSelected] = useState<number>();
  const [preview, setPreview] = useState<Blob>();
  const [problem, setProblem] = useState<string>();
  const { pdf: previewPdf } = usePdf(preview);
  const edits = readEdits(options);
  const segment = content?.page === page ? content.segments.find(({ id }) => id === selected) : undefined;
  const edit = edits.find((candidate) => candidate.page === page && candidate.segment === selected);

  useEffect(() => {
    if (!pdf) return setEditor(undefined);
    let alive = true;
    void (async () => {
      const { PdfTextEditor } = await import("../../pdf/edit-text");
      const bytes = new Uint8Array(await file.arrayBuffer());
      try {
        // Said now rather than after the work is done.
        assertNotSigned(bytes);
        const opened = await PdfTextEditor.open(bytes, pdf);
        if (alive) setEditor(opened);
      } catch (caught) {
        if (alive) setProblem(t(caught instanceof OperationError ? caught.message : "Ce PDF est protégé contre les modifications : déverrouillez-le d'abord (Déverrouiller un PDF)."));
      }
    })();
    return () => {
      alive = false;
    };
  }, [pdf, file]);

  useEffect(() => {
    if (!editor || !pdf) return;
    let alive = true;
    void Promise.all([editor.segments(page), pdf.getPage(page)]).then(([segments, pdfPage]) => {
      if (alive) setContent({ page, segments, viewport: pdfPage.getViewport({ scale: 1 }) });
    });
    return () => {
      alive = false;
    };
  }, [editor, pdf, page]);

  // The preview is the result itself: what is seen is what is downloaded.
  const fontNames = Object.keys(options).filter((key) => key.startsWith("font:")).join();
  useEffect(() => {
    if (!editor) return;
    if (edits.length === 0) {
      setPreview(undefined);
      return setProblem(undefined);
    }
    let alive = true;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const bytes = await editor.apply(edits, await readFonts(options));
          if (!alive) return;
          setPreview(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }));
          setProblem(undefined);
        } catch (caught) {
          if (alive) setProblem(caught instanceof Error ? caught.message : String(caught));
        }
      })();
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [editor, options.edits, fontNames]);

  const setText = (text: string | undefined) => {
    const others = edits.filter((candidate) => candidate !== edit);
    const isChanged = text !== undefined && text !== segment!.text;
    setOption("edits", JSON.stringify(isChanged ? [...others, { page, segment: segment!.id, text } satisfies TextEdit] : others));
  };

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!pdf || !editor || !content) return problem ? <p className="text-sm text-destructive">{problem}</p> : <LoaderCircle className="mx-auto my-16 animate-spin" />;
  return (
    <div className="grid gap-4 rounded-lg border bg-card p-4">
      {segment ? (
        <SegmentForm key={`${page}-${segment.id}`} segment={segment} text={edit?.text ?? segment.text} edit={edit} editor={editor} hasFont={fontNames} onText={setText}
          onFont={(font) => setOption(`font:${segment.fontName}`, font)} />
      ) : (
        <p className="text-sm">{content.segments.length > 0 ? t("Cliquez sur un texte de la page pour le modifier.") : t("Aucun texte modifiable sur cette page : c'est une image, ou un texte dessiné sans vraie police.")}</p>
      )}
      {problem && <p className="text-sm text-destructive" role="alert">{problem}</p>}
      <PdfPageView pdf={previewPdf ?? pdf} page={page} onPage={(next) => { setPage(next); setSelected(undefined); }}>
        {content.page === page && content.segments.map((candidate) => (
          <button
            key={candidate.id}
            type="button"
            aria-label={t("Modifier : {text}", { text: candidate.text })}
            aria-pressed={candidate.id === selected}
            onClick={() => setSelected(candidate.id)}
            style={zoneStyle(toZone(candidate.box, content.viewport))}
            className={cn(
              "absolute cursor-text rounded-[2px] hover:bg-violet-500/15 hover:outline hover:outline-violet-500 focus-visible:outline-2 focus-visible:outline-violet-600",
              candidate.id === selected && "outline-2 outline-violet-600",
              edits.some((other) => other.page === page && other.segment === candidate.id) && candidate.id !== selected && "border-b-2 border-violet-500",
            )}
          />
        ))}
      </PdfPageView>
    </div>
  );
}

function SegmentForm({ segment, text, edit, editor, hasFont, onText, onFont }: {
  segment: TextSegment;
  text: string;
  edit: TextEdit | undefined;
  editor: PdfTextEditor;
  /** Names of the complete fonts given so far, to check again when one is added. */
  hasFont: string;
  onText: (text: string | undefined) => void;
  onFont: (font: File) => void;
}) {
  const id = useId();
  const [missing, setMissing] = useState<string[]>([]);
  const [fontProblem, setFontProblem] = useState<string>();
  const picker = useRef<HTMLInputElement>(null);
  const isFontGiven = hasFont.split(",").includes(`font:${segment.fontName}`);
  const { queryLocalFonts } = window as unknown as FontAccess;

  useEffect(() => {
    if (!edit) return setMissing([]);
    let alive = true;
    void editor.missingCharacters(edit).then((characters) => alive && setMissing(characters));
    return () => {
      alive = false;
    };
  }, [editor, edit?.text]);

  const useFont = async (font: Blob) => {
    try {
      const name = await fontNameOf(new Uint8Array(await font.arrayBuffer()));
      if (!isSameFont(name, segment.fontName)) return setFontProblem(t("Ce fichier contient la police {found}, il faut {wanted}.", { found: name, wanted: segment.fontName }));
      setFontProblem(undefined);
      onFont(new File([font], name));
    } catch (caught) {
      setFontProblem(t(caught instanceof Error ? caught.message : String(caught)));
    }
  };

  const findInstalled = async () => {
    try {
      const fonts = await queryLocalFonts!.call(window, {});
      const match = fonts.find((font) => isSameFont(font.postscriptName, segment.fontName));
      if (!match) return setFontProblem(t("La police {name} n'est pas installée sur cet ordinateur.", { name: segment.fontName }));
      await useFont(await match.blob());
    } catch {
      setFontProblem(t("Le navigateur n'a pas donné accès aux polices de l'ordinateur."));
    }
  };

  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{t("Nouveau texte")}</Label>
      <div className="flex gap-2">
        <Input id={id} value={text} autoFocus onChange={(event) => onText(event.target.value)} />
        <Button variant="outline" size="icon" disabled={!edit} onClick={() => onText(undefined)} aria-label={t("Revenir au texte d'origine")}><RotateCcw /></Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("Police du PDF : {name}, {size} pt.", { name: segment.fontName || "?", size: Math.round(segment.fontSize * 10) / 10 })}{" "}
        {/[\uE000-\uF8FF]/.test(text) && t("Un petit carré remplace des lettres liées que ce PDF ne nomme pas : gardez-le pour les garder.")}
      </p>
      {missing.length > 0 && !isFontGiven && (
        <div className="grid gap-2 rounded-md border border-dashed p-3 text-sm" role="status">
          <p>{t("Ce PDF n'embarque pas toutes les lettres de {name}. Il manque : {letters}", { name: segment.fontName, letters: missing.join(" ") })}</p>
          <p className="text-muted-foreground">{t("Donnez à rohan la police complète pour garder exactement la même :")}</p>
          <div className="flex flex-wrap gap-2">
            {queryLocalFonts && <Button size="sm" onClick={() => void findInstalled()}><MonitorSmartphone /> {t("La chercher sur cet ordinateur")}</Button>}
            <Button size="sm" variant="outline" onClick={() => picker.current?.click()}><FileUp /> {t("Choisir son fichier (.ttf, .otf)")}</Button>
            <input ref={picker} type="file" accept=".ttf,.otf" className="sr-only" tabIndex={-1} aria-hidden onChange={(event) => event.target.files?.[0] && void useFont(event.target.files[0])} />
          </div>
          {fontProblem && <p className="text-destructive" role="alert">{fontProblem}</p>}
        </div>
      )}
    </div>
  );
}
