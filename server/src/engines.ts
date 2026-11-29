/**
 * The native engines of the rohan server, one per operation the browser cannot do itself.
 * Each engine says which files it takes, validates its options against a whitelist, and builds the command.
 * Commands are spawned without a shell: arguments are never parsed by a shell, so no injection.
 */

export interface Command {
  binary: string;
  args: string[];
  /** Files to write in the job folder before the run, by name (qpdf reads its passwords from one). */
  files?: Record<string, string>;
  /** Path of the result, in the job folder. */
  output: string;
  /** Exit codes that mean success (qpdf: 3 = success with warnings). */
  okCodes?: number[];
}

export interface Engine {
  id: string;
  /** Accepted extensions; the input is saved as input.<ext> (LibreOffice reads the extension). */
  inputs: string[];
  /** First bytes the input must start with, when the format has a signature. */
  signature?: string;
  /** Binary checked at startup to know whether the engine is installed. */
  binary: string;
  options: Record<string, (value: string) => boolean>;
  command(dir: string, input: string, options: Record<string, string>): Command;
  outputName(baseName: string, options: Record<string, string>): string;
  contentType(options: Record<string, string>): string;
}

const oneOf = (...values: string[]) => (value: string) => values.includes(value);
/** Passwords: printable, no line break (they go on a line of qpdf's argument file), 128 characters at most. */
const password = (value: string) => value.length <= 128 && !/[\u0000-\u001f\u007f]/.test(value);
const PDF = "application/pdf";

const OFFICE_TYPES: Record<string, string> = {
  pdf: PDF,
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  odt: "application/vnd.oasis.opendocument.text",
  epub: "application/epub+zip",
};

/** LibreOffice export filters for the text formats; "pdf" is chosen by LibreOffice from the document type. */
const OFFICE_FILTERS: Record<string, string> = { pdf: "pdf", docx: "docx:MS Word 2007 XML", odt: "odt", epub: "epub" };

export const ENGINES: Engine[] = [
  {
    id: "pdf-compress",
    inputs: ["pdf"],
    signature: "%PDF",
    binary: "gs",
    options: { preset: oneOf("screen", "ebook", "printer") },
    command: (dir, input, options) => ({
      binary: "gs",
      args: [
        "-sDEVICE=pdfwrite", "-dCompatibilityLevel=1.6", `-dPDFSETTINGS=/${options.preset ?? "ebook"}`,
        // -dSAFER: PostScript in the PDF cannot read or write files.
        "-dSAFER", "-dNOPAUSE", "-dBATCH", "-dQUIET", `-sOutputFile=${dir}/output.pdf`, input,
      ],
      output: `${dir}/output.pdf`,
    }),
    outputName: (base) => `${base}-compressed.pdf`,
    contentType: () => PDF,
  },
  {
    id: "pdf-protect",
    inputs: ["pdf"],
    signature: "%PDF",
    binary: "qpdf",
    options: { password },
    // The password goes in an argument file, not on the command line where `ps` would show it.
    command: (dir, input, options) => ({
      binary: "qpdf",
      args: [`@${dir}/args.txt`],
      files: { "args.txt": ["--encrypt", options.password ?? "", options.password ?? "", "256", "--", input, `${dir}/output.pdf`].join("\n") },
      output: `${dir}/output.pdf`,
      okCodes: [0, 3],
    }),
    outputName: (base) => `${base}-protected.pdf`,
    contentType: () => PDF,
  },
  {
    id: "pdf-unlock",
    inputs: ["pdf"],
    signature: "%PDF",
    binary: "qpdf",
    options: { password },
    command: (dir, input, options) => ({
      binary: "qpdf",
      args: [`@${dir}/args.txt`],
      files: { "args.txt": [`--password=${options.password ?? ""}`, "--decrypt", input, `${dir}/output.pdf`].join("\n") },
      output: `${dir}/output.pdf`,
      okCodes: [0, 3],
    }),
    outputName: (base) => `${base}-unlocked.pdf`,
    contentType: () => PDF,
  },
  {
    id: "document-convert",
    inputs: ["docx", "doc", "odt", "rtf", "pptx", "ppt", "odp", "xlsx", "xls", "ods"],
    binary: "soffice",
    options: { format: oneOf("pdf", "docx", "odt", "epub") },
    command: (dir, input, options) => {
      const format = options.format ?? "pdf";
      return {
        binary: "soffice",
        args: [
          // A profile per job: two LibreOffice runs sharing one profile block each other.
          `-env:UserInstallation=file://${dir}/profile`,
          "--headless", "--norestore", "--nolockcheck", "--nodefault",
          "--convert-to", OFFICE_FILTERS[format]!, "--outdir", `${dir}/out`, input,
        ],
        output: `${dir}/out/input.${format}`,
      };
    },
    outputName: (base, options) => `${base}.${options.format ?? "pdf"}`,
    contentType: (options) => OFFICE_TYPES[options.format ?? "pdf"] ?? "application/octet-stream",
  },
];
