import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { msg, t } from "../../i18n";
import type { Options, OptionValue } from "../../operations/types";
import { href, navigate } from "../router";
import { setHandoffFiles } from "../state";

/** The signatures rohan can make. Each one is a tool with one of its settings already chosen. */
const SIGNATURES = [
  {
    tool: "pdf-stamp",
    setting: { key: "kind", value: "image" },
    name: msg("Signature dessinée"),
    level: msg("Niveau simple"),
    proof: msg("Une image de votre signature, comme un papier signé puis scanné. Elle ne prouve rien à elle seule."),
    use: msg("Formulaire, courrier ou devis, quand aucune signature électronique n'est exigée."),
  },
  {
    tool: "pdf-sign",
    setting: { key: "identity", value: "self" },
    name: msg("Électronique, sans certificat"),
    level: msg("Niveau simple"),
    proof: msg("Toute modification du PDF se voit. Personne ne garantit votre nom : Acrobat affiche « identité inconnue »."),
    use: msg("Accord interne, ou entre personnes qui se connaissent."),
  },
  {
    tool: "pdf-sign",
    setting: { key: "identity", value: "p12" },
    name: msg("Électronique, avec certificat"),
    level: msg("Simple ou avancé, selon le certificat"),
    proof: msg("Toute modification du PDF se voit, et l'autorité qui a délivré votre fichier .p12 garantit votre nom."),
    use: msg("Contrat ou document professionnel, si le destinataire accepte ce certificat."),
  },
];

/** The European Commission's list: the only official one that covers every country of the site's languages. */
const QUALIFIED_PROVIDERS_URL = "https://eidas.ec.europa.eu/efda/trust-services/browse/eidas/tls";

interface SignatureGuideProps {
  operationId: string;
  files: File[];
  options: Options;
  setOption: (key: string, value: OptionValue) => void;
}

/** Compares the kinds of signature by what they prove and when to use them; a click switches to one, with the same files. */
export function SignatureGuide({ operationId, files, options, setOption }: SignatureGuideProps) {
  const isSigning = operationId === "pdf-sign" || (operationId === "pdf-stamp" && options.kind === "image");
  if (!isSigning) return null;

  const choose = ({ tool, setting }: (typeof SIGNATURES)[number]) => {
    if (tool === operationId) return setOption(setting.key, setting.value);
    setHandoffFiles(files, { [setting.key]: setting.value });
    navigate({ page: "tool", id: tool });
  };

  return (
    <section className="grid gap-3" aria-label={t("Quelle signature choisir ?")}>
      <h2 className="caption">{t("Quelle signature choisir ?")}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {SIGNATURES.map((signature) => {
          const isCurrent = signature.tool === operationId && options[signature.setting.key] === signature.setting.value;
          return (
            <button
              key={signature.name}
              type="button"
              aria-pressed={isCurrent}
              onClick={() => choose(signature)}
              className={cn(
                "grid content-start gap-2 rounded-lg border bg-card p-4 text-start text-sm transition-colors hover:border-primary/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                isCurrent && "border-primary bg-primary/5",
              )}
            >
              <SignatureText name={signature.name} level={signature.level} proof={signature.proof} use={signature.use} />
            </button>
          );
        })}
        <div className="grid content-start gap-2 rounded-lg border border-dashed p-4 text-sm">
          <SignatureText
            name={msg("Qualifiée, hors de rohan")}
            level={msg("Niveau qualifié")}
            proof={msg("Équivaut à une signature manuscrite dans toute l'Union européenne. rohan ne peut pas la faire : il faut un prestataire agréé.")}
            use={msg("Administration, marché public ou acte à fort enjeu, quand ce niveau est demandé.")}
          />
          <a className="inline-flex items-center gap-1 text-primary hover:underline" href={QUALIFIED_PROVIDERS_URL} target="_blank" rel="noreferrer">
            {t("Voir les prestataires agréés")} <ExternalLink className="size-3.5" />
          </a>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("Le destinataire décide du niveau qu'il accepte : vérifiez-le avant de signer. Pour combiner les deux, dessinez d'abord, puis signez : modifier un PDF casse sa signature électronique.")}{" "}
        <a className="text-primary hover:underline" href={href({ page: "tool", id: "pdf-verify" })}>{t("Vérifier la signature d'un PDF")}</a>
      </p>
    </section>
  );
}

function SignatureText({ name, level, proof, use }: { name: string; level: string; proof: string; use: string }) {
  return (
    <>
      <span className="flex flex-wrap items-center gap-2 font-medium">
        {t(name)} <Badge variant="outline">{t(level)}</Badge>
      </span>
      <span className="text-muted-foreground">{t(proof)}</span>
      <span>{t(use)}</span>
    </>
  );
}
