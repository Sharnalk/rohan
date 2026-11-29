import type { Block } from "../types";

/** A standalone HTML document. Consecutive list items share one list. */
export function toHtml(blocks: Block[], title = "Document"): string {
  const body: string[] = [];
  let openList: "ul" | "ol" | undefined;

  for (const block of blocks) {
    const list = block.kind === "list-item" ? (/^\d/.test(block.marker) ? "ol" : "ul") : undefined;
    if (openList && openList !== list) {
      body.push(`</${openList}>`);
      openList = undefined;
    }
    if (list && !openList) {
      body.push(`<${list}>`);
      openList = list;
    }
    if (block.kind === "heading") body.push(`<h${block.level}>${escapeHtml(block.text)}</h${block.level}>`);
    else if (block.kind === "paragraph") body.push(`<p>${escapeHtml(block.text)}</p>`);
    else body.push(`  <li>${escapeHtml(block.text)}</li>`);
  }
  if (openList) body.push(`</${openList}>`);

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
</head>
<body>
${body.join("\n")}
</body>
</html>
`;
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!);
}
