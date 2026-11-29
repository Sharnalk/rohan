/**
 * Turns the path of an archive entry into a safe relative path, or undefined when it must be skipped.
 * Protects against "zip slip": entries named "../../etc/passwd", "/root/x" or "C:\\Windows\\x" would
 * otherwise be written outside the extraction folder by the tool that saves them.
 */
export function safeEntryPath(name: string): string | undefined {
  if (/[\u0000-\u001f]/.test(name)) return undefined;
  const parts = name.replace(/\\/g, "/").replace(/^[a-zA-Z]:/, "").split("/");
  const kept: string[] = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") return undefined;
    kept.push(part);
  }
  return kept.length > 0 ? kept.join("/") : undefined;
}

/** "a.txt", "a.txt" → "a.txt", "a (2).txt": names must be unique inside an archive and in a download list. */
export function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>();
  return names.map((name) => {
    let candidate = name;
    const dot = name.lastIndexOf(".");
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
    for (let index = 2; seen.has(candidate.toLowerCase()); index++) candidate = `${stem} (${index})${ext}`;
    seen.add(candidate.toLowerCase());
    return candidate;
  });
}
