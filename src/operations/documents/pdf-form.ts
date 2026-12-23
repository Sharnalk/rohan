import type { PDFAcroField, PDFDocument } from "pdf-lib";
import { baseName } from "../../files/detect";
import { booleanOption, type FileOperation, OperationError, type Options, stringOption } from "../types";
import { assertNotSigned, loadPdf, savePdf } from "./pdf-lib";

/** Answers by full field name. Boxes and radio buttons: the PDF object of the ticked one, as pdf.js names it ("12R"), "" for none. */
export type FormValues = Record<string, string>;

export const readFormValues = (options: Options): FormValues => JSON.parse(stringOption(options, "values") || "{}") as FormValues;

export const pdfForm: FileOperation = {
  kind: "file",
  id: "pdf-form",
  name: "Remplir un formulaire PDF",
  description: "Remplir un Cerfa ou tout formulaire PDF directement sur la page, puis le figer si besoin pour que les réponses ne changent plus.",
  category: "documents",
  aliases: ["fill pdf", "fill form", "cerfa", "remplir pdf", "formulaire", "pdf form", "acroform", "flatten pdf", "aplatir pdf"],
  inputs: ["pdf"],
  outputs: ["pdf"],
  runtime: "main",
  batch: "each",
  maxFiles: 1,
  needsEditor: true,
  fields: [
    { kind: "boolean", key: "flatten", label: "Figer les réponses", default: false, help: "Les champs deviennent du texte simple : plus personne ne peut les modifier dans un lecteur PDF." },
  ],
  validate(_files, options) {
    if (Object.keys(readFormValues(options)).length === 0 && !booleanOption(options, "flatten")) return "Remplissez au moins un champ.";
  },
  async run([file], options) {
    const { PDFDropdown, PDFCheckBox, PDFOptionList, PDFRadioGroup, PDFTextField } = await import("pdf-lib");
    assertNotSigned(new Uint8Array(await file!.arrayBuffer()));
    const doc = await loadPdf(file!, file!.name);
    const form = doc.getForm();
    if (form.getFields().length === 0) throw new OperationError("Ce PDF n'a pas de champ à remplir. Utilisez « Ajouter du texte, une image ou une signature ».");

    for (const [name, value] of Object.entries(readFormValues(options))) {
      const field = form.getFieldMaybe(name);
      if (field instanceof PDFTextField) {
        // Rich text would keep showing the old answer.
        if (field.isRichFormatted()) field.disableRichFormatting();
        field.setText(value || undefined);
      } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
        if (value) field.select(value);
        else field.clear();
      } else if (field instanceof PDFCheckBox || field instanceof PDFRadioGroup) {
        await tick(doc, field.acroField, value);
      }
    }
    try {
      if (booleanOption(options, "flatten")) form.flatten();
      return [{ name: `${baseName(file!.name)}-rempli.pdf`, blob: await savePdf(doc) }];
    } catch (error) {
      if (error instanceof Error && error.message.includes("WinAnsi")) {
        throw new OperationError("Une réponse contient des caractères que la police standard des PDF ne sait pas écrire (alphabet latin seulement).");
      }
      throw error;
    }
  },
};

/** Ticks the box whose state has this name, and unticks the others: one field can have several boxes (yes / no). */
async function tick(doc: PDFDocument, field: PDFAcroField, value: string): Promise<void> {
  const { PDFAcroButton, PDFName, PDFRef } = await import("pdf-lib");
  if (!(field instanceof PDFAcroButton)) return;
  const off = PDFName.of("Off");
  // By object, not by label: two buttons may have the same one.
  const [, number, generation] = /^(\d+)R(\d*)$/.exec(value) ?? [];
  const ticked = number && doc.context.lookup(PDFRef.of(Number(number), Number(generation)));
  const on = field.getWidgets().find((widget) => widget.dict === ticked)?.getOnValue();
  field.dict.set(PDFName.of("V"), on ?? off);
  for (const widget of field.getWidgets()) widget.setAppearanceState(on !== undefined && widget.getOnValue() === on ? on : off);
}
