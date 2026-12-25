import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { type Field, isVisible, type Options, type OptionValue } from "../../operations/types";
import { t } from "../../i18n";

/** The settings of a tool, built from its field descriptions. */
export function OptionsForm({
  fields,
  options,
  onChange,
}: {
  fields: Field[];
  options: Options;
  onChange: (key: string, value: OptionValue) => void;
}) {
  const visible = fields.filter((field) => isVisible(field, options));
  if (visible.length === 0) return null;
  return (
    <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
      {visible.map((field) => (
        <FieldControl key={field.key} field={field} value={options[field.key]} onChange={(value) => onChange(field.key, value)} />
      ))}
    </div>
  );
}

function FieldControl({ field, value, onChange }: { field: Field; value: OptionValue; onChange: (value: OptionValue) => void }) {
  const id = useId();
  const help = field.help && <p className="text-xs text-muted-foreground">{field.help}</p>;
  const wide = field.kind === "text" && field.multiline;

  if (field.kind === "boolean") {
    return (
      <div className="flex items-start gap-3 sm:col-span-2">
        <Switch id={id} checked={value === true} onCheckedChange={onChange} className="mt-0.5" />
        <div className="grid gap-1">
          <Label htmlFor={id}>{field.label}</Label>
          {help}
        </div>
      </div>
    );
  }

  return (
    <div className={wide ? "grid gap-1.5 sm:col-span-2" : "grid content-start gap-1.5"}>
      <Label htmlFor={id}>
        {field.label}
        {field.kind === "number" && field.unit && <span className="font-normal text-muted-foreground"> · {t(field.unit)}</span>}
      </Label>
      {field.kind === "select" && (
        <Select value={String(value ?? field.default)} onValueChange={onChange}>
          <SelectTrigger id={id} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {field.choices.map((choice) => (
              <SelectItem key={choice.value} value={choice.value}>
                {choice.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {field.kind === "number" && field.slider && (
        <div className="flex items-center gap-3">
          <input type="range" id={id} min={field.min} max={field.max} step={field.step ?? 1} value={Number(value ?? field.default)} onChange={(event) => onChange(Number(event.target.value))} className="h-9 min-w-0 flex-1 accent-primary" />
          <span className="caption w-10 text-end tabular-nums">{Number(value ?? field.default)}</span>
        </div>
      )}
      {field.kind === "number" && !field.slider && (
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          min={field.min}
          max={field.max}
          step={field.step ?? 1}
          value={value === undefined ? "" : String(value)}
          onChange={(event) => onChange(event.target.value === "" ? undefined : Number(event.target.value))}
        />
      )}
      {field.kind === "text" && field.multiline && (
        <Textarea id={id} value={String(value ?? "")} placeholder={field.placeholder} onChange={(event) => onChange(event.target.value)} rows={3} />
      )}
      {field.kind === "text" && !field.multiline && (
        <Input
          id={id}
          type={field.secret ? "password" : "text"}
          autoComplete={field.secret ? "off" : undefined}
          spellCheck={field.secret ? false : undefined}
          value={String(value ?? "")}
          placeholder={field.placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {field.kind === "file" && (
        <div className="flex items-center gap-2">
          <Input
            id={id}
            type="file"
            accept={field.accept}
            className="cursor-pointer file:mr-3"
            onChange={(event) => onChange(event.target.files?.[0])}
          />
        </div>
      )}
      {field.kind === "file" && value instanceof File && <p className="caption truncate">{t("Choisi : {name}", { name: value.name })}</p>}
      {help}
    </div>
  );
}
