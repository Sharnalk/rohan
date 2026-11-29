import type { ComponentType } from "react";
import type { Options, OptionValue } from "../../operations/types";
import { PdfMetadataEditor } from "./pdf-metadata-editor";
import { PdfPagesEditor } from "./pdf-pages-editor";
import { PdfStampEditor } from "./pdf-stamp-editor";
import { TrimEditor } from "./trim-editor";

export interface EditorProps {
  files: File[];
  options: Options;
  setOption: (key: string, value: OptionValue) => void;
}

/**
 * Visual editors for the tools that need more than a form. An editor only edits options:
 * the operation itself does the work. `handles`: fields the editor replaces in the settings form.
 */
export const EDITORS: Record<string, { component: ComponentType<EditorProps>; handles: string[] }> = {
  "pdf-organize": { component: PdfPagesEditor, handles: ["pages", "rotations"] },
  "pdf-stamp": { component: PdfStampEditor, handles: ["x", "y"] },
  "pdf-metadata": { component: PdfMetadataEditor, handles: [] },
  "video-trim": { component: TrimEditor, handles: [] },
  "audio-trim": { component: TrimEditor, handles: [] },
};
