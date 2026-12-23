/**
 * Finds the text-showing operators (Tj, TJ, ' and ") in a page's drawing instructions, with their exact place in
 * the stream, so that one of them can be replaced without touching anything else.
 * The stream is handled as a "latin1" string: one character per byte.
 */

export interface TextOperator {
  start: number;
  end: number;
  operator: "Tj" | "TJ" | "'" | '"';
  /** The bytes shown, all strings together: the character codes of the font. */
  codes: string;
  /** Name of the font in the page's resources ("F1"), and the operands of Tf as written ("/F1 12"). */
  fontKey: string;
  fontOperands: string;
  /** For ": word and character spacing, as written. */
  spacing: string;
}

interface Token { kind: "operator" | "string" | "name" | "other"; value: string; start: number }

const WHITESPACE = "\0\t\n\f\r ";
const DELIMITERS = "()<>[]{}/%";
const ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };

const isSpace = (char: string | undefined) => char === undefined || WHITESPACE.includes(char);
const isRegular = (char: string | undefined) => char !== undefined && !WHITESPACE.includes(char) && !DELIMITERS.includes(char);

export function findTextOperators(stream: string): TextOperator[] {
  const found: TextOperator[] = [];
  let operands: Token[] = [];
  let font = { key: "", operands: "" };
  const fontStack: (typeof font)[] = [];
  let position = 0;

  const readLiteral = (): string => {
    let value = "";
    let depth = 1;
    for (position++; position < stream.length; position++) {
      const char = stream[position]!;
      if (char === "\\") {
        const next = stream[++position] ?? "";
        const octal = /^[0-7]{1,3}/.exec(stream.slice(position, position + 3))?.[0];
        if (octal) {
          value += String.fromCharCode(parseInt(octal, 8) & 0xff);
          position += octal.length - 1;
        } else if (next === "\r") {
          // An escaped line break is not part of the string.
          if (stream[position + 1] === "\n") position++;
        } else if (next !== "\n") value += ESCAPES[next] ?? next;
        continue;
      }
      if (char === "(") depth++;
      if (char === ")" && --depth === 0) break;
      value += char;
    }
    position++;
    return value;
  };

  const readHex = (): string => {
    const close = stream.indexOf(">", position);
    const digits = stream.slice(position + 1, close).replace(/[^0-9a-f]/gi, "");
    position = close + 1;
    return (digits.length % 2 ? `${digits}0` : digits).replace(/../g, (pair) => String.fromCharCode(parseInt(pair, 16)));
  };

  /** The bytes of an inline image can look like anything: jump to the EI that ends it. */
  const skipInlineImage = () => {
    const end = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g;
    end.lastIndex = position + 1;
    const match = end.exec(stream);
    position = match ? match.index + 3 : stream.length;
  };

  while (position < stream.length) {
    const char = stream[position]!;
    const start = position;
    if (isSpace(char)) {
      position++;
    } else if (char === "%") {
      while (position < stream.length && stream[position] !== "\n" && stream[position] !== "\r") position++;
    } else if (char === "(") {
      operands.push({ kind: "string", value: readLiteral(), start });
    } else if (char === "<" && stream[position + 1] !== "<") {
      operands.push({ kind: "string", value: readHex(), start });
    } else if (char === "/") {
      position++;
      while (isRegular(stream[position])) position++;
      operands.push({ kind: "name", value: stream.slice(start + 1, position), start });
    } else if (!isRegular(char)) {
      // [ ] << >> { }: only their place matters.
      position++;
      operands.push({ kind: "other", value: char, start });
    } else {
      while (isRegular(stream[position])) position++;
      const word = stream.slice(start, position);
      if (/^[+-.\d]/.test(word)) {
        operands.push({ kind: "other", value: word, start });
        continue;
      }
      if (word === "true" || word === "false" || word === "null") continue;
      if (word === "ID") skipInlineImage();
      else if (word === "q") fontStack.push(font);
      else if (word === "Q") font = fontStack.pop() ?? font;
      else if (word === "Tf") {
        const name = operands.findLast((token) => token.kind === "name");
        if (name) font = { key: decodeName(name.value), operands: stream.slice(name.start, start).trim() };
      } else if (word === "Tj" || word === "TJ" || word === "'" || word === '"') {
        const strings = operands.filter((token) => token.kind === "string");
        // Operands left over from a damaged operator are not ours: start at the first one that is.
        const first = word === "TJ" ? operands.findLast((token) => token.value === "[" && token.kind === "other") : word === '"' ? operands.at(-3) : operands.at(-1);
        found.push({
          start: first?.start ?? start,
          end: position,
          operator: word,
          codes: strings.map((token) => token.value).join(""),
          fontKey: font.key,
          fontOperands: font.operands,
          spacing: word === '"' ? operands.slice(-3, -1).map((token) => token.value).join(" ") : "",
        });
      }
      operands = [];
    }
  }
  return found;
}

/** "/A#20B" → "A B". */
const decodeName = (name: string) => name.replace(/#([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
