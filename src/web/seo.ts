import { t } from "../i18n";
import { CATEGORIES, getOperation } from "../operations/registry";
import type { Operation } from "../operations/types";
import type { Route } from "./router";

/** Titles and descriptions of the pages: in the tab, and in the pages the build writes for search engines. */
export const homeTitle = () => t("rohan · Outils PDF, image, vidéo et audio gratuits, sans envoi de fichier");
export const homeDescription = () =>
  t("Fusionner, compresser, convertir et signer vos PDF, images, vidéos et fichiers audio, gratuitement et sans compte. Les fichiers sont traités dans votre navigateur.");

export const guideDescription = () =>
  t("Créez une chaîne d'outils, réglez chaque étape et relancez-la sur d'autres fichiers en un clic, dans votre navigateur.");

export function toolTitle(operation: Operation): string {
  return t("{name} en ligne, gratuit · rohan", { name: operation.name });
}

export function toolDescription(operation: Operation): string {
  const where =
    operation.kind === "file" && operation.runtime === "server"
      ? t("Gratuit et sans compte : le fichier est traité sur le serveur rohan, puis supprimé.")
      : t("Gratuit et sans compte : le fichier reste sur votre appareil.");
  return `${operation.description} ${where}`;
}

export function routeTitle(route: Route): string {
  if (route.page === "tool") {
    const operation = getOperation(route.id);
    return operation ? toolTitle(operation) : `${t("Outil introuvable")} · rohan`;
  }
  if (route.page === "category") return `${CATEGORIES.find((category) => category.id === route.category)?.name ?? ""} · rohan`;
  if (route.page === "format") return `${t("Fichiers {format}", { format: route.format.toUpperCase() })} · rohan`;
  const titles: Partial<Record<Route["page"], string>> = {
    formats: t("Formats"),
    workflows: t("Chaînes d'outils"),
    workflow: t("Chaîne d'outils"),
    guide: t("Enchaîner des outils, pas à pas"),
    activity: t("Activité"),
    settings: t("Paramètres"),
  };
  const title = titles[route.page];
  return title ? `${title} · rohan` : homeTitle();
}
