import { Search } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { readZones, writeZones, type Zone } from "../../operations/zones";
import type { PatternName } from "../../pdf/find-text";
import { msg, t } from "../../i18n";
import { PdfPageView, toZone, usePdf } from "../components/pdf-page-view";
import { AddZoneButton, ZonePicker } from "../components/zone-picker";
import type { EditorProps } from ".";

const PATTERN_LABELS: [PatternName, string][] = [
  ["email", msg("E-mails")], ["phone", msg("Téléphones")], ["iban", msg("IBAN")], ["card", msg("Cartes bancaires")], ["nir", msg("Numéros de sécurité sociale")],
];

interface SearchResult { found: number; /** Pages that are pictures: the search cannot read them. */ scans: number[] }

/** Draw black boxes on the pages, or let a search place them. Everything it finds stays visible, and can be removed. */
export function PdfRedactEditor({ files, options, setOption }: EditorProps) {
  const id = useId();
  const { pdf, error } = usePdf(files[0]);
  const [page, setPage] = useState(1);
  const [words, setWords] = useState("");
  const [patterns, setPatterns] = useState<PatternName[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [result, setResult] = useState<SearchResult>();
  const zones = readZones(options);
  const setZones = (changed: Zone[]) => setOption("zones", writeZones(changed));
  const others = zones.filter((zone) => zone.page !== page);
  const setPageZones = (changed: Zone[]) => setZones([...others, ...changed.map((zone) => ({ ...zone, page }))]);

  const search = async () => {
    if (!pdf) return;
    setIsSearching(true);
    try {
      const { placedLines, readShowOperations } = await import("../../pdf/page-text");
      const { findBoxes } = await import("../../pdf/find-text");
      const found: Zone[] = [];
      const scans: number[] = [];
      for (let number = 1; number <= pdf.numPages; number++) {
        const pdfPage = await pdf.getPage(number);
        const lines = placedLines(await readShowOperations(pdfPage, { annotations: true }));
        if (lines.length === 0) scans.push(number);
        const viewport = pdfPage.getViewport({ scale: 1 });
        found.push(...findBoxes(lines, words.split("\n"), patterns).map((box) => ({ ...toZone(box, viewport), page: number })));
      }
      const isNew = (zone: Zone) => !zones.some((other) => other.page === zone.page && Math.abs(other.x - zone.x) < 1e-3 && Math.abs(other.y - zone.y) < 1e-3);
      setZones([...zones, ...found.filter(isNew)]);
      setResult({ found: found.length, scans });
      if (found[0]) setPage(found[0].page!);
    } finally {
      setIsSearching(false);
    }
  };

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  return (
    <div className="grid gap-5 rounded-lg border bg-card p-4">
      <div className="grid gap-3">
        <Label htmlFor={`${id}-words`}>{t("Mots à supprimer, un par ligne")}</Label>
        <Textarea id={`${id}-words`} rows={3} value={words} onChange={(event) => setWords(event.target.value)} placeholder={"Anne Martin\n12 rue des Lilas"} />
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {PATTERN_LABELS.map(([name, label]) => (
            <Label key={name} className="font-normal">
              <Checkbox checked={patterns.includes(name)} onCheckedChange={(checked) => setPatterns((current) => (checked ? [...current, name] : current.filter((other) => other !== name)))} />
              {t(label)}
            </Label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={() => void search()} disabled={!pdf || isSearching || (words.trim() === "" && patterns.length === 0)}>
            <Search /> {isSearching ? t("Recherche…") : t("Trouver et marquer")}
          </Button>
          {result && <p className="text-sm" role="status">{t("Trouvés : {count}", { count: result.found })}</p>}
        </div>
        {result && result.scans.length > 0 && (
          <p className="text-sm text-destructive">{t("Pages {pages} : ce sont des images, la recherche ne les lit pas. Marquez-les à la main.", { pages: result.scans.join(", ") })}</p>
        )}
        <p className="text-xs text-muted-foreground">
          {t("Relisez chaque page avant de partager : la recherche ne lit pas les images, ni un mot coupé en fin de ligne. Toutes les pages deviennent des images ; pour y chercher à nouveau du texte, passez ensuite le résultat dans l'OCR.")}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="caption">{t("Glissez sur la page pour marquer une zone")} · {t("Zones : {count}", { count: zones.length })}</h2>
        <AddZoneButton onAdd={(zone) => setZones([...zones, { ...zone, page }])} />
      </div>
      {pdf && (
        <PdfPageView pdf={pdf} page={page} onPage={setPage}>
          <ZonePicker zones={zones.filter((zone) => zone.page === page)} onChange={setPageZones} look="black" />
        </PdfPageView>
      )}
    </div>
  );
}
