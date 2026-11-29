import { Archive, AudioLines, Braces, FileText, Film, Image, type LucideIcon } from "lucide-react";
import type { Category } from "../../operations/types";

export const CATEGORY_ICONS: Record<Category, LucideIcon> = {
  documents: FileText,
  video: Film,
  images: Image,
  audio: AudioLines,
  data: Braces,
  archives: Archive,
};

/** "rohan", with Heaven's Door's hat on the "o" (same line art as the extension icon). */
export function Brand() {
  return (
    <span className="inline-flex items-baseline text-[17px] font-semibold tracking-tight">
      r
      <span className="relative inline-block">
        o
        <svg
          className="absolute -top-[7px] left-1/2 h-[9px] w-[15px] -translate-x-1/2 fill-none stroke-current"
          viewBox="0 0 24 16"
          strokeWidth={1.6}
          aria-hidden="true"
        >
          <ellipse cx="12" cy="13" rx="11" ry="2.5" />
          <path d="M6 3 7 13M18 3l-1 10" />
          <ellipse cx="12" cy="3" rx="6" ry="1.6" />
          <path d="M10 4.6v8.9M14 4.6v8.9M6.5 8.2a5.6 1.4 0 0 0 11 0" />
        </svg>
      </span>
      han
    </span>
  );
}
