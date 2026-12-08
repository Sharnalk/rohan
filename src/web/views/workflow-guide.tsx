import { ArrowRight, Lightbulb, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { WorkflowStep } from "../../jobs/workflow";
import { getOperation } from "../../operations/registry";
import { defaultOptions, type Options } from "../../operations/types";
import { href, navigate } from "../router";
import { createWorkflow, saveWorkflow } from "../workflows";
import { msg, t } from "../../i18n";

const STEPS = [
  [msg("Créer une chaîne"), msg("Dans Chaînes, cliquez sur « Nouvelle ». Ou déposez des fichiers sur l'accueil, puis « Enchaîner des outils sur ces fichiers » : ils seront déjà prêts.")],
  [msg("Ajouter les étapes"), msg("Choisissez le premier outil, puis les suivants. rohan ne propose que les outils qui acceptent ce que l'étape d'avant produit.")],
  [msg("Régler chaque étape"), msg("Chaque étape garde ses réglages : format, qualité, taille… Ils sont enregistrés avec la chaîne.")],
  [msg("Lancer"), msg("Ajoutez vos fichiers et lancez : les étapes s'exécutent dans l'ordre, dans votre navigateur. Le résultat final se télécharge seul ou en ZIP.")],
] as const;

/** Ready-made chains, only browser tools, to try in one click. */
const EXAMPLES: { name: string; steps: [string, Options][] }[] = [
  { name: msg("Photos en PDF léger"), steps: [["image-resize", { maxWidth: 1600 }], ["images-to-pdf", { page: "a4" }]] },
  { name: msg("Le son d'une vidéo, au bon volume"), steps: [["video-extract-audio", {}], ["audio-normalize", {}]] },
  { name: msg("Images allégées dans un ZIP"), steps: [["image-compress", { format: "webp" }], ["archive-create", {}]] },
];

const TIPS = [
  msg("Les chaînes sont enregistrées dans ce navigateur uniquement."),
  msg("Les outils qui demandent un fichier à part (un certificat, une image à placer) ne peuvent pas entrer dans une chaîne."),
  msg("Sans chaîne aussi, un résultat peut passer dans un autre outil : bouton « Continuer avec ce résultat »."),
];

function tryExample(example: (typeof EXAMPLES)[number]): void {
  const steps: WorkflowStep[] = example.steps.map(([operationId, options]) => {
    const operation = getOperation(operationId);
    return { operationId, options: { ...(operation ? defaultOptions(operation) : {}), ...options } };
  });
  const workflow = { ...createWorkflow(steps), name: t(example.name) };
  saveWorkflow(workflow);
  navigate({ page: "workflow", id: workflow.id });
}

/** A short tutorial on workflows, with chains to try. */
export function WorkflowGuide() {
  return (
    <div className="mx-auto grid max-w-3xl gap-12 px-4 py-10 sm:px-8 sm:py-14">
      <header className="grid gap-3">
        <p className="caption">{t("Guide")}</p>
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-5xl">{t("Enchaîner des outils, pas à pas")}</h1>
        <p className="text-muted-foreground text-pretty">
          {t("Une chaîne applique plusieurs outils à la suite : chaque étape reçoit les fichiers produits par la précédente. Créez-la une fois, relancez-la sur d'autres fichiers en un clic.")}
        </p>
      </header>

      <ol className="relative grid gap-8 border-s ps-8">
        {STEPS.map(([title, text], index) => (
          <li key={title} className="relative">
            <span className="absolute -start-[calc(2rem+1px)] top-0 grid size-8 -translate-x-1/2 place-items-center rounded-full border bg-background font-mono text-xs font-semibold text-primary rtl:translate-x-1/2">
              {String(index + 1).padStart(2, "0")}
            </span>
            <h2 className="font-semibold">{t(title)}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t(text)}</p>
          </li>
        ))}
      </ol>

      <section className="grid gap-3" aria-labelledby="examples">
        <h2 id="examples" className="caption">{t("Exemples à essayer")}</h2>
        <div className="grid border-t">
          {EXAMPLES.map((example) => (
            <div key={example.name} className="flex flex-wrap items-center gap-3 border-b px-2 py-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{t(example.name)}</p>
                <p className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                  {example.steps.map(([id], index) => (
                    <span key={id} className="flex items-center gap-1.5">
                      {index > 0 && <ArrowRight className="size-3 rtl:-scale-x-100" />}
                      <span className="rounded border px-1.5 py-0.5">{getOperation(id)?.name ?? id}</span>
                    </span>
                  ))}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => tryExample(example)}>{t("Essayer")}</Button>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-3 rounded-xl border bg-card p-5" aria-labelledby="tips">
        <h2 id="tips" className="flex items-center gap-2 text-sm font-semibold"><Lightbulb className="size-4 text-gold" /> {t("Bon à savoir")}</h2>
        <ul className="grid list-disc gap-1.5 ps-5 text-sm text-muted-foreground">
          {TIPS.map((tip) => <li key={tip}>{t(tip)}</li>)}
        </ul>
      </section>

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => navigate({ page: "workflow", id: createWorkflow().id })}><Plus /> {t("Créer ma chaîne")}</Button>
        <Button variant="ghost" asChild><a href={href({ page: "workflows" })}>{t("Toutes les chaînes")}</a></Button>
      </div>
    </div>
  );
}
