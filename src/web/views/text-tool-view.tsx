import { Check, Copy, Download, Upload } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { describeError } from "../../jobs/queue";
import { CATEGORIES } from "../../operations/registry";
import { rememberTool } from "../../operations/search";
import { defaultOptions, type Options, type OptionValue, type TextOperation } from "../../operations/types";
import { OptionsForm } from "../components/options-form";
import { href } from "../router";
import { saveBlob } from "../state";
import { t } from "../../i18n";

/** shortcut: texts above this size are not loaded into the editor; such files belong to the file tools. */
const MAX_INPUT_BYTES = 20 * 1024 * 1024;

/** Side of the PNG, in pixels: sharp when printed 10 cm wide. */
const PNG_SIZE = 1200;
const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** Text tools: the result updates as you type, nothing to run. */
export function TextToolView({ operation }: { operation: TextOperation }) {
  const [input, setInput] = useState("");
  const [second, setSecond] = useState("");
  const [options, setOptions] = useState<Options>(() => defaultOptions(operation));
  const [result, setResult] = useState<{ output?: string; error?: string }>({});
  const [copied, setCopied] = useState(false);
  const category = CATEGORIES.find((candidate) => candidate.id === operation.category)!;
  const setOption = useCallback((key: string, value: OptionValue) => setOptions((current) => ({ ...current, [key]: value })), []);

  useEffect(() => rememberTool(operation.id), [operation.id]);

  useEffect(() => {
    if (!input && !second) return setResult({});
    let current = true;
    // Debounced: formatting a large JSON on every key press would lag.
    const timer = setTimeout(() => {
      operation
        .run(input, options, second)
        .then((output) => current && setResult({ output }))
        .catch((error: unknown) => current && setResult({ error: describeError(error) }));
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [operation, input, second, options]);

  const isPicture = operation.outputSyntax === "svg";
  const savePng = async () => {
    const image = new Image();
    image.src = svgUrl(result.output!);
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = PNG_SIZE;
    const context = canvas.getContext("2d")!;
    // Whole black and white cells: no grey edges.
    context.imageSmoothingEnabled = false;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, PNG_SIZE, PNG_SIZE);
    context.drawImage(image, 0, 0, PNG_SIZE, PNG_SIZE);
    canvas.toBlob((blob) => blob && saveBlob(blob, operation.outputName(options).replace(/\.svg$/, ".png")), "image/png");
  };

  const copy = async () => {
    if (!result.output) return;
    await navigator.clipboard.writeText(result.output);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:px-8">
      <header>
        <a href={href({ page: "category", category: operation.category })} className="caption hover:text-foreground">{category.name}</a>
        <h1 className="mt-1 text-xl font-semibold tracking-tight">{operation.name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{operation.description}</p>
      </header>

      {operation.fields.length > 0 && (
        <div className="rounded-lg border bg-card p-4">
          <OptionsForm fields={operation.fields} options={options} onChange={setOption} />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className={cn("grid gap-4", operation.secondInputLabel && "lg:col-span-2 lg:grid-cols-2")}>
          <TextInput label={operation.inputLabel} value={input} onChange={setInput} />
          {operation.secondInputLabel && <TextInput label={operation.secondInputLabel} value={second} onChange={setSecond} />}
        </div>

        <div className={cn("grid content-start gap-1.5", operation.secondInputLabel && "lg:col-span-2")}>
          <div className="flex h-7 items-center justify-between">
            <span className="text-sm font-medium">{t("Résultat")}</span>
            <span className="flex gap-1">
              <Button size="sm" variant="ghost" disabled={!result.output} onClick={() => void copy()}>
                {copied ? <Check /> : <Copy />} {copied ? t("Copié") : t("Copier")}
              </Button>
              {isPicture && (
                <Button size="sm" variant="ghost" disabled={!result.output} onClick={() => void savePng()}>
                  <Download /> PNG
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={!result.output} onClick={() => saveBlob(new Blob([result.output ?? ""], { type: isPicture ? "image/svg+xml" : "text/plain" }), operation.outputName(options))}>
                <Download /> {isPicture ? "SVG" : t("Télécharger")}
              </Button>
            </span>
          </div>
          <Output operation={operation} result={result} />
        </div>
      </div>
    </div>
  );
}

function TextInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const id = useId();
  const [error, setError] = useState<string>();
  return (
    <div className="grid content-start gap-1.5">
      <div className="flex h-7 items-center justify-between">
        <Label htmlFor={id}>{label}</Label>
        <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[0.8rem] font-medium hover:bg-muted">
          <Upload className="size-3.5" /> {t("Ouvrir un fichier")}
          <input
            type="file"
            className="sr-only"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              if (file.size > MAX_INPUT_BYTES) return setError(t("Ce fichier est trop gros pour l'éditeur de texte (20 Mo au maximum)."));
              setError(undefined);
              onChange(await file.text());
            }}
          />
        </label>
      </div>
      <Textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        spellCheck={false}
        placeholder={t("Collez ou tapez ici")}
        className="min-h-[340px] resize-y font-mono text-xs leading-relaxed"
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

function Output({ operation, result }: { operation: TextOperation; result: { output?: string; error?: string } }) {
  const base = "min-h-[340px] overflow-auto rounded-md border bg-card p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all";
  if (result.error) return <div className={cn(base, "text-destructive")} role="alert">{t(result.error)}</div>;
  if (!result.output) return <div className={cn(base, "text-muted-foreground")}>{t("Le résultat s'affiche ici pendant la saisie.")}</div>;
  if (operation.outputSyntax === "svg") {
    return (
      <div className="grid min-h-[340px] place-items-center rounded-md border bg-white p-6">
        <img src={svgUrl(result.output)} alt={operation.name} className="size-64 [image-rendering:pixelated]" />
      </div>
    );
  }
  if (operation.outputSyntax === "diff") {
    return (
      <div className={cn(base, "p-0")}>
        {result.output.replace(/\n$/, "").split("\n").map((line, index) => (
          <div
            key={index}
            className={cn("px-3", line.startsWith("+ ") && "bg-success/15 text-success", line.startsWith("- ") && "bg-destructive/15 text-destructive")}
          >
            {line || " "}
          </div>
        ))}
      </div>
    );
  }
  return <pre className={base}>{result.output}</pre>;
}
