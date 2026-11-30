import { CATEGORIES, getOperation } from "../operations/registry";
import type { Operation } from "../operations/types";
import type { Route } from "./router";

/** Titles and descriptions of the pages: in the tab, and in the pages the build writes for search engines. */
export const HOME_TITLE = "rohan · Outils PDF, image, vidéo et audio gratuits, sans envoi de fichier";
export const HOME_DESCRIPTION =
  "Fusionner, compresser, convertir et signer vos PDF, images, vidéos et fichiers audio, gratuitement et sans compte. Les fichiers sont traités dans votre navigateur.";

export function toolTitle(operation: Operation): string {
  return `${operation.name} en ligne, gratuit · rohan`;
}

export function toolDescription(operation: Operation): string {
  const where =
    operation.kind === "file" && operation.runtime === "server"
      ? "Gratuit et sans compte : le fichier est traité sur le serveur rohan, puis supprimé."
      : "Gratuit et sans compte : le fichier reste sur votre appareil.";
  return `${operation.description} ${where}`;
}

export function routeTitle(route: Route): string {
  if (route.page === "tool") {
    const operation = getOperation(route.id);
    return operation ? toolTitle(operation) : "Outil introuvable · rohan";
  }
  if (route.page === "category") return `${CATEGORIES.find((category) => category.id === route.category)?.name ?? ""} · rohan`;
  if (route.page === "format") return `Fichiers ${route.format.toUpperCase()} · rohan`;
  const titles: Partial<Record<Route["page"], string>> = {
    formats: "Formats · rohan",
    workflows: "Chaînes d'outils · rohan",
    workflow: "Chaîne d'outils · rohan",
    activity: "Activité · rohan",
    settings: "Paramètres · rohan",
  };
  return titles[route.page] ?? HOME_TITLE;
}
