import { OperationError } from "../types";

/** Encodings used before UTF-8. The browser knows them all (TextDecoder) but the two of DOS. */
export const CODE_PAGES = [
  { value: "utf-8", label: "UTF-8" },
  { value: "windows-1252", label: "Windows, Europe de l'Ouest (1252, ANSI)" },
  { value: "cp850", label: "DOS, Europe de l'Ouest (850)" },
  { value: "cp437", label: "DOS, États-Unis (437)" },
  { value: "iso-8859-15", label: "Latin-9 (ISO 8859-15)" },
  { value: "macintosh", label: "Mac ancien (Mac Roman)" },
  { value: "utf-16le", label: "UTF-16 LE (« Unicode » de Windows)" },
  { value: "utf-16be", label: "UTF-16 BE" },
  { value: "windows-1250", label: "Windows, Europe centrale (1250)" },
  { value: "windows-1251", label: "Windows, cyrillique (1251)" },
  { value: "koi8-r", label: "Cyrillique Unix (KOI8-R)" },
  { value: "windows-1253", label: "Windows, grec (1253)" },
  { value: "windows-1254", label: "Windows, turc (1254)" },
  { value: "windows-1255", label: "Windows, hébreu (1255)" },
  { value: "windows-1256", label: "Windows, arabe (1256)" },
  { value: "shift_jis", label: "Japonais (Shift JIS)" },
  { value: "euc-jp", label: "Japonais (EUC-JP)" },
  { value: "gb18030", label: "Chinois simplifié (GB 18030)" },
  { value: "big5", label: "Chinois traditionnel (Big5)" },
  { value: "euc-kr", label: "Coréen (EUC-KR)" },
];

/** Characters of the bytes 128 to 255; the first 128 are ASCII. */
const DOS_CHARACTERS: Record<string, string> = {
  cp850: "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0",
  cp437: "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0",
};

/** Byte order mark, else valid UTF-8, else the most common one: Windows Western Europe. */
function detectEncoding(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return "utf-8";
  } catch {
    return "windows-1252";
  }
}

/** Bytes → text. The byte order mark, if any, is removed. */
export function decodeText(bytes: Uint8Array, encoding = "auto"): string {
  const chosen = encoding === "auto" ? detectEncoding(bytes) : encoding;
  const table = DOS_CHARACTERS[chosen];
  if (table) {
    // Latin-1 keeps every byte as the character of the same number: the upper half is then replaced.
    // Not TextDecoder("latin1"): browsers read it as windows-1252.
    const parts: string[] = [];
    for (let index = 0; index < bytes.length; index += 0x8000) parts.push(String.fromCharCode(...bytes.subarray(index, index + 0x8000)));
    return parts.join("").replace(/[\x80-\xff]/g, (char) => table[char.charCodeAt(0) - 128]!);
  }
  if (!CODE_PAGES.some((page) => page.value === chosen)) throw new OperationError(`Encodage inconnu « ${chosen} ».`);
  return new TextDecoder(chosen).decode(bytes);
}
