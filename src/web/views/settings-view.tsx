import { ChartColumn, Cpu, Server, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { OPERATIONS } from "../../operations/registry";
import { updateSettings } from "../../settings";
import { allowAnalytics, analyticsAllowed, analyticsEnabled } from "../analytics";
import { useServerStatus, useSettings } from "../state";
import { t } from "../../i18n";

export function SettingsView() {
  const settings = useSettings();
  const server = useServerStatus();
  const serverTools = OPERATIONS.filter((operation) => operation.kind === "file" && operation.runtime === "server");
  const localCount = OPERATIONS.length - serverTools.length;
  const [measured, setMeasured] = useState(analyticsAllowed);

  return (
    <div className="mx-auto grid max-w-3xl gap-8 px-4 py-8 sm:px-8">
      <header>
        <h1 className="text-xl font-semibold tracking-tight">{t("Paramètres et confidentialité")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("Enregistrés dans ce navigateur uniquement.")}</p>
      </header>

      <section className="grid gap-3 rounded-lg border bg-card p-4">
        <h2 className="flex items-center gap-2 text-sm font-medium"><Cpu className="size-4" /> {t("Dans votre navigateur")} · {t("{count} outils", { count: localCount })}</h2>
        <p className="text-sm text-muted-foreground">
          {t("Ces outils lisent vos fichiers sur cet appareil, avec pdf.js, pdf-lib, FFmpeg (WebAssembly), Tesseract, les codecs d'image du navigateur et Web Crypto. Les fichiers ne le quittent jamais : aucun envoi, aucun compte.")}
        </p>
      </section>

      <section className="grid gap-4 rounded-lg border bg-card p-4">
        <h2 className="flex items-center gap-2 text-sm font-medium"><Server className="size-4" /> {t("Sur le serveur rohan")} · {t("{count} outils", { count: serverTools.length })}</h2>
        <p className="text-sm text-muted-foreground">
          {t("{tools} ont besoin de logiciels installés. Pour ceux-là, le fichier est envoyé au serveur rohan de ce site, traité dans un dossier temporaire supprimé aussitôt après, et jamais journalisé.", { tools: serverTools.map((operation) => operation.name).join(", ") })}
        </p>
        <p className="caption">
          {t("Serveur :")} {server === undefined ? t("vérification…") : server.available ? t("disponible · {count} moteurs", { count: server.operations.length }) : t("indisponible sur ce site")}
        </p>
        <div className="flex items-start gap-3">
          <Switch id="settings-server" checked={settings.allowServer} onCheckedChange={(checked) => updateSettings({ allowServer: checked })} className="mt-0.5" />
          <Label htmlFor="settings-server" className="leading-snug">{t("Autoriser ces outils à envoyer des fichiers au serveur")}</Label>
        </div>
      </section>

      <section className="grid gap-3 rounded-lg border bg-card p-4">
        <h2 className="flex items-center gap-2 text-sm font-medium"><ShieldCheck className="size-4" /> {t("Signatures")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("« Ajouter du texte, une image ou une signature » place une image de signature : elle n'a pas de valeur juridique à elle seule. « Signer avec un certificat » crée une signature électronique PAdES avec votre propre certificat : les lecteurs peuvent vérifier qui a signé et que le PDF n'a pas changé. Sa valeur juridique dépend de votre certificat (pour une signature qualifiée eIDAS, le certificat doit être qualifié et sa clé conservée sur un dispositif qualifié, comme une carte à puce), pas de rohan.")}
        </p>
      </section>

      {analyticsEnabled && (
        <section className="grid gap-4 rounded-lg border bg-card p-4">
          <h2 className="flex items-center gap-2 text-sm font-medium"><ChartColumn className="size-4" /> {t("Audience")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("Ce site compte ses visites et les outils utilisés (l'outil et le nombre de fichiers), avec son propre serveur Umami : aucun cookie, aucun nom ni contenu de fichier, rien quand votre navigateur demande à ne pas être suivi.")}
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
            <Label htmlFor="settings-analytics" className="leading-snug">{t("Compter mes visites")}</Label>
          </div>
        </section>
      )}

      <section className="grid gap-3 rounded-lg border bg-card p-4">
        <h2 className="text-sm font-medium">{t("Historique")}</h2>
        <p className="text-sm text-muted-foreground">{t("rohan retient les outils utilisés récemment, pour la recherche.")}</p>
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
            {t("Oublier les outils récents")}
          </Button>
        </div>
      </section>
    </div>
  );
}
