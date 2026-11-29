import { groupBlocks } from "./layout/group-blocks";
import { groupLines } from "./layout/group-lines";
import { toHtml } from "./render/to-html";
import { toMarkdown } from "./render/to-markdown";
import { toText } from "./render/to-text";
import type { TextItem } from "./types";

export interface Conversion {
  text: string;
  markdown: string;
  html: string;
}

/** The whole pipeline: items → lines → blocks, then every output from the same blocks. */
export function convertPages(pages: TextItem[][], title?: string): Conversion {
  const blocks = groupBlocks(pages.map(groupLines));
  return { text: toText(blocks), markdown: toMarkdown(blocks), html: toHtml(blocks, title) };
}
