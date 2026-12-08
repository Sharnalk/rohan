import { baseName } from "../../files/detect";
import { type FileOperation, OperationError, stringOption } from "../types";
import { parseCsv, writeCsv } from "./csv";
import { readXlsx, writeXlsx } from "./xlsx";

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

export const xlsxToCsv: FileOperation = {
  kind: "file",
  id: "xlsx-csv",
  name: "Excel en CSV",
  description: "Transformer un classeur .xlsx en CSV : la première feuille, ou un fichier par feuille.",
  category: "data",
  aliases: ["xlsx to csv", "excel to csv", "export sheet", "spreadsheet to csv"],
  inputs: ["xlsx"],
  outputs: ["csv"],
  runtime: "worker",
  batch: "each",
  fields: [
    {
      kind: "select",
      key: "sheets",
      label: "Feuilles",
      default: "first",
      choices: [
        { value: "first", label: "La première" },
        { value: "all", label: "Toutes, un CSV par feuille" },
      ],
    },
    {
      kind: "select",
      key: "delimiter",
      label: "Séparateur",
      default: ",",
      choices: [
        { value: ",", label: "Virgule" },
        { value: ";", label: "Point-virgule (Excel français)" },
        { value: "tab", label: "Tabulation" },
      ],
    },
  ],
  async run([file], options) {
    const delimiter = stringOption(options, "delimiter") === "tab" ? "	" : stringOption(options, "delimiter");
    const sheets = await readXlsx(new Uint8Array(await file!.arrayBuffer()));
    const chosen = stringOption(options, "sheets") === "all" ? sheets : sheets.slice(0, 1);
    if (chosen.every((sheet) => sheet.rows.length === 0)) throw new OperationError("Ce classeur est vide.");
    const name = baseName(file!.name);
    // A BOM so that Excel reads the accents as UTF-8 when the CSV is opened again.
    return chosen.map((sheet) => ({
      name: chosen.length > 1 ? `${name} - ${sheet.name.replace(/[\/:*?"<>|]/g, "_")}.csv` : `${name}.csv`,
      blob: new Blob(["﻿", writeCsv(sheet.rows, delimiter)], { type: "text/csv" }),
    }));
  },
};
