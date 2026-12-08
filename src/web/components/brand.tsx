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

/** One accent per category, for icons on cards: readable on light and dark backgrounds. */
export const CATEGORY_ACCENTS: Record<Category, string> = {
  documents: "bg-rose-500/12 text-rose-600 dark:text-rose-400",
  video: "bg-violet-500/12 text-violet-600 dark:text-violet-400",
  images: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
  audio: "bg-sky-500/12 text-sky-600 dark:text-sky-400",
  data: "bg-amber-500/12 text-amber-700 dark:text-amber-400",
  archives: "bg-slate-500/12 text-slate-600 dark:text-slate-300",
};

/** "rohan", with Heaven's Door's hat on the "o" (same line art as the extension icon). */
export function Brand() {
  return (
    <span dir="ltr" className="inline-flex items-baseline text-[17px] font-semibold tracking-tight">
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
