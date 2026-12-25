import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { extensionOf } from "../../files/detect";
import { t } from "../../i18n";

const TEXT = new Set(["txt", "md", "html", "json", "xml", "yaml", "toml", "csv", "srt", "vtt", "ass", "sql", "diff", "md5", "sha1", "sha256", "sha512", "crc32"]);
const IMAGE = new Set(["png", "jpg", "webp", "avif", "gif", "svg", "ico", "bmp"]);
const VIDEO = new Set(["mp4", "webm", "mov", "mkv"]);
const AUDIO = new Set(["mp3", "wav", "flac", "ogg", "opus", "m4a", "aac"]);
/** Above this size, text is cut: a 50 MB string would freeze the page. */
const MAX_TEXT = 200_000;

export function previewKind(name: string): "text" | "image" | "video" | "audio" | "pdf" | undefined {
  const ext = extensionOf(name);
  if (TEXT.has(ext)) return "text";
  if (IMAGE.has(ext)) return "image";
  if (VIDEO.has(ext)) return "video";
  if (AUDIO.has(ext)) return "audio";
  if (ext === "pdf") return "pdf";
  return undefined;
}

/** Shows a result in the page: text, image, video, audio, or PDF in the browser's viewer. */
export function ResultPreview({ name, blob }: { name: string; blob: Blob }) {
  const kind = previewKind(name);
  const [url, setUrl] = useState<string>();
  const [text, setText] = useState<string>();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (kind === "text") {
      let alive = true;
      void blob.slice(0, MAX_TEXT).text().then((value) => alive && setText(value));
      return () => {
        alive = false;
      };
    }
    // The browser needs the type to show PDFs and media from a blob: URL.
    const typed = kind === "pdf" && blob.type !== "application/pdf" ? new Blob([blob], { type: "application/pdf" }) : blob;
    const objectUrl = URL.createObjectURL(typed);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob, kind]);

  // The whole file, even when the preview is cut.
  const copy = async () => {
    await navigator.clipboard.writeText(await blob.text());
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (kind === "text") {
    return (
      <div className="grid gap-2">
        <Button size="sm" variant="outline" className="justify-self-end" onClick={() => void copy()}>
          {copied ? <Check /> : <Copy />} {copied ? t("Copié") : t("Copier")}
        </Button>
        <pre className="max-h-[420px] overflow-auto rounded-md border bg-background p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
          {text}
          {blob.size > MAX_TEXT && <span className="text-muted-foreground">{"\n"}… {t("(aperçu coupé, téléchargez le fichier pour tout voir)")}</span>}
        </pre>
      </div>
    );
  }
  if (!url) return null;
  if (kind === "image") return <img src={url} alt={name} className="max-h-[420px] rounded-md border bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:16px_16px] object-contain" />;
  if (kind === "video") return <video src={url} controls className="max-h-[420px] w-full rounded-md border bg-black" />;
  if (kind === "audio") return <audio src={url} controls className="w-full" />;
  if (kind === "pdf") return <iframe src={url} title={name} className="h-[520px] w-full rounded-md border bg-white" />;
  return null;
}
