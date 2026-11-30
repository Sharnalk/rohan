import { baseName } from "../../files/detect";
import { type FileOperation, stringOption } from "../types";
import { parseCsv } from "./csv";
import { writeXlsx } from "./xlsx";

export const csvToXlsx: FileOperation = {
  kind: "file",
  id: "csv-xlsx",
  name: "CSV en Excel",
  description: "Transformer des CSV en classeurs .xlsx. Les nombres restent des nombres, les zéros en tête restent du texte.",
  category: "data",
  aliases: ["csv to xlsx", "csv to excel", "spreadsheet", "tsv to xlsx"],
  inputs: ["csv", "txt"],
  outputs: ["xlsx"],
  runtime: "worker",
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "delimiter",
      label: "Séparateur",
      default: "auto",
      choices: [
        { value: "auto", label: "Détecter" },
        { value: ",", label: "Virgule" },
        { value: ";", label: "Point-virgule" },
        { value: "tab", label: "Tabulation" },
      ],
    },
  ],
  async run([file], options) {
    const delimiter = stringOption(options, "delimiter");
    const rows = parseCsv(await file!.text(), delimiter === "auto" ? undefined : delimiter === "tab" ? "\t" : delimiter);
    const name = baseName(file!.name);
    const xlsx = await writeXlsx(rows, name);
    return [{ name: `${name}.xlsx`, blob: new Blob([xlsx as Uint8Array<ArrayBuffer>], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }) }];
  },
};
