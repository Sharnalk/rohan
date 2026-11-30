import { OperationError } from "../types";

/** Re-indents (or minifies) an XML document, with the browser's XML parser. Main thread only (DOMParser). */
export function formatXml(text: string, indent: string): string {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const error = doc.querySelector("parsererror");
  if (error) throw new OperationError(`XML invalide : ${error.textContent?.split("\n").find((line) => line.trim()) ?? ""}`);

  const minify = indent === "";
  const lines: string[] = [];
  const declaration = /^\s*<\?xml[^?]*\?>/.exec(text)?.[0].trim();
  if (declaration) lines.push(declaration);

  const write = (node: Node, depth: number) => {
    const pad = minify ? "" : indent.repeat(depth);
    switch (node.nodeType) {
      case Node.ELEMENT_NODE: {
        const element = node as Element;
        const attributes = [...element.attributes].map((attribute) => ` ${attribute.name}="${escapeAttribute(attribute.value)}"`).join("");
        const children = [...element.childNodes].filter((child) => !(child.nodeType === Node.TEXT_NODE && child.textContent!.trim() === ""));
        if (children.length === 0) {
          lines.push(`${pad}<${element.tagName}${attributes}/>`);
        } else if (children.length === 1 && children[0]!.nodeType === Node.TEXT_NODE) {
          lines.push(`${pad}<${element.tagName}${attributes}>${escapeText(children[0]!.textContent!.trim())}</${element.tagName}>`);
        } else {
          lines.push(`${pad}<${element.tagName}${attributes}>`);
          for (const child of children) write(child, depth + 1);
          lines.push(`${pad}</${element.tagName}>`);
        }
        break;
      }
      case Node.TEXT_NODE:
        lines.push(pad + escapeText(node.textContent!.trim()));
        break;
      case Node.CDATA_SECTION_NODE:
        lines.push(`${pad}<![CDATA[${node.textContent}]]>`);
        break;
      case Node.COMMENT_NODE:
        if (!minify) lines.push(`${pad}<!--${node.textContent}-->`);
        break;
      case Node.PROCESSING_INSTRUCTION_NODE: {
        const instruction = node as ProcessingInstruction;
        lines.push(`${pad}<?${instruction.target} ${instruction.data}?>`);
        break;
      }
    }
  };
  for (const child of doc.childNodes) if (child.nodeType !== Node.DOCUMENT_TYPE_NODE) write(child, 0);
  return lines.join(minify ? "" : "\n") + (minify ? "" : "\n");
}

function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttribute(text: string): string {
  return escapeText(text).replace(/"/g, "&quot;");
}
