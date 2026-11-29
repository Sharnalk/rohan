import { ChartColumn, Cpu, Server, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { OPERATIONS } from "../../operations/registry";
import { updateSettings } from "../../settings";
import { allowAnalytics, analyticsAllowed, analyticsEnabled } from "../analytics";
import { useServerStatus, useSettings } from "../state";

export function SettingsView() {
  const settings = useSettings();
  const server = useServerStatus();
  const serverTools = OPERATIONS.filter((operation) => operation.kind === "file" && operation.runtime === "server");
  const localCount = OPERATIONS.length - serverTools.length;
  const [measured, setMeasured] = useState(analyticsAllowed);

  return (
    <div className="mx-auto grid max-w-3xl gap-8 px-4 py-8 sm:px-8">
      <header>
        <h1 className="text-xl font-semibold tracking-tight">Settings & privacy</h1>
        <p className="mt-1 text-sm text-muted-foreground">Saved in this browser only.</p>
      </header>

      <section className="grid gap-3 rounded-lg border bg-card p-4">
        <h2 className="flex items-center gap-2 text-sm font-medium"><Cpu className="size-4" /> In your browser · {localCount} tools</h2>
        <p className="text-sm text-muted-foreground">
          These tools read your files on this device, with pdf.js, pdf-lib, FFmpeg (WebAssembly), Tesseract, the browser's image
          codecs and Web Crypto. The files never leave it: no upload, no account.
        </p>
      </section>

      <section className="grid gap-4 rounded-lg border bg-card p-4">
        <h2 className="flex items-center gap-2 text-sm font-medium"><Server className="size-4" /> On the rohan server · {serverTools.length} tools</h2>
        <p className="text-sm text-muted-foreground">
          {serverTools.map((operation) => operation.name).join(", ")} need native software. When you run one, the file is sent to the
          rohan server of this website, processed in a temporary folder deleted right after, and never logged.
        </p>
        <p className="caption">
          Server: {server === undefined ? "checking…" : server.available ? `available · ${server.operations.length} engines` : "not available on this website"}
        </p>
        <div className="flex items-start gap-3">
          <Switch id="settings-server" checked={settings.allowServer} onCheckedChange={(checked) => updateSettings({ allowServer: checked })} className="mt-0.5" />
          <Label htmlFor="settings-server" className="leading-snug">Allow these tools to send files to the server</Label>
        </div>
      </section>

      <section className="grid gap-3 rounded-lg border bg-card p-4">
        <h2 className="flex items-center gap-2 text-sm font-medium"><ShieldCheck className="size-4" /> Signatures</h2>
        <p className="text-sm text-muted-foreground">
          “Add text, image or signature” places a picture of a signature: it has no legal value on its own.
          “Sign with a certificate” makes a PAdES digital signature with your own certificate file: readers can check who signed and that
          the PDF did not change. Its legal level depends on your certificate (for an eIDAS qualified signature, the certificate must be
          qualified and its key held on a qualified device, like a smart card), not on rohan.
        </p>
      </section>

      {analyticsEnabled && (
        <section className="grid gap-4 rounded-lg border bg-card p-4">
          <h2 className="flex items-center gap-2 text-sm font-medium"><ChartColumn className="size-4" /> Audience</h2>
          <p className="text-sm text-muted-foreground">
            This website counts its visits and which tools are used (the tool and the number of files), with its own Umami server: no
            cookie, no file name or content, nothing when your browser asks not to be tracked.
          </p>
          <div className="flex items-start gap-3">
            <Switch
              id="settings-analytics"
              checked={measured}
              onCheckedChange={(checked) => {
                allowAnalytics(checked);
                setMeasured(checked);
              }}
              className="mt-0.5"
            />
            <Label htmlFor="settings-analytics" className="leading-snug">Count my visits</Label>
          </div>
        </section>
      )}

      <section className="grid gap-3 rounded-lg border bg-card p-4">
        <h2 className="text-sm font-medium">History</h2>
        <p className="text-sm text-muted-foreground">rohan remembers the tools you used recently, for the search.</p>
        <div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              try {
                localStorage.removeItem("rohan-recent-tools");
              } catch {
                // Nothing stored.
              }
            }}
          >
            Forget recent tools
          </Button>
        </div>
      </section>
    </div>
  );
}
