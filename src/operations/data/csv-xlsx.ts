import { baseName } from "../../files/detect";
import { type FileOperation, stringOption } from "../types";
import { parseCsv } from "./csv";
import { writeXlsx } from "./xlsx";

export const csvToXlsx: FileOperation = {
  kind: "file",
  id: "csv-xlsx",
  name: "CSV to Excel",
  description: "Turn CSV files into .xlsx spreadsheets. Numbers stay numbers, leading zeros stay text.",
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
      label: "Separator",
      default: "auto",
      choices: [
        { value: "auto", label: "Detect" },
        { value: ",", label: "Comma" },
        { value: ";", label: "Semicolon" },
        { value: "tab", label: "Tab" },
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
