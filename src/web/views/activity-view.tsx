import { Button } from "@/components/ui/button";
import { jobQueue } from "../../jobs/queue";
import { getOperation } from "../../operations/registry";
import { recentTools } from "../../operations/search";
import { JobList } from "../components/job-list";
import { OperationRow } from "../components/operation-row";
import { useJobs } from "../state";
import { t } from "../../i18n";

/** Jobs of this session (results live in memory until the page is closed) and recently used tools. */
export function ActivityView() {
  const jobs = useJobs();
  const recent = recentTools().map(getOperation).filter((operation) => operation !== undefined);
  const finished = jobs.some((job) => job.state !== "queued" && job.state !== "processing");

  return (
    <div className="mx-auto grid max-w-4xl gap-10 px-4 py-8 sm:px-8">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{t("Activité")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("Les tâches de cet onglet. Les résultats restent en mémoire, dans cet onglet seulement, jusqu'à sa fermeture.")}</p>
        </div>
        {finished && <Button variant="outline" size="sm" onClick={() => jobQueue.clearFinished()}>{t("Effacer les terminées")}</Button>}
      </header>

      {jobs.length > 0 ? <JobList jobs={jobs} showOperation /> : <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">{t("Aucune tâche pour l'instant. Déposez un fichier sur l'accueil pour commencer.")}</p>}

      {recent.length > 0 && (
        <section>
          <h2 className="caption mb-2">{t("Outils utilisés récemment")}</h2>
          <div className="divide-y overflow-hidden rounded-lg border bg-card">
            {recent.map((operation) => <OperationRow key={operation.id} operation={operation} />)}
          </div>
        </section>
      )}
    </div>
  );
}
