import type { ComponentType } from "react";
import type { Options, OptionValue } from "../../operations/types";
import { adjust, watermark } from "../../operations/images/retouch";
import { BlurEditor } from "./blur-editor";
import { CropEditor } from "./crop-editor";
import { PdfFormEditor } from "./pdf-form-editor";
import { PdfMetadataEditor } from "./pdf-metadata-editor";
import { PdfPagesEditor } from "./pdf-pages-editor";
import { PdfRedactEditor } from "./pdf-redact-editor";
import { PdfStampEditor } from "./pdf-stamp-editor";
import { PdfTextEditorView } from "./pdf-text-editor";
import { retouchPreview } from "./retouch-preview";
import { ScanEditor } from "./scan-editor";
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
  "pdf-edit": { component: PdfTextEditorView, handles: [] },
  "pdf-form": { component: PdfFormEditor, handles: [] },
  "pdf-redact": { component: PdfRedactEditor, handles: [] },
  "photo-scan": { component: ScanEditor, handles: [] },
  "image-crop": { component: CropEditor, handles: [] },
  "image-adjust": { component: retouchPreview(adjust), handles: [] },
  "image-watermark": { component: retouchPreview(watermark), handles: [] },
  "image-blur": { component: BlurEditor, handles: [] },
  "video-blur": { component: BlurEditor, handles: [] },
  "video-trim": { component: TrimEditor, handles: [] },
  "audio-trim": { component: TrimEditor, handles: [] },
};
