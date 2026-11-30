import { useEffect, useState } from "react";
import { formatsIn } from "../operations/registry";
import { CATEGORY_SLUGS, categoryFromSlug, toolFromSlug, toolSlug } from "../operations/slugs";
import type { Category } from "../operations/types";

/**
 * Real addresses, for search engines and shared links: /fusionner-pdf · /categorie/video · /formats · /format/jpg ·
 * /chaines · /chaine/3f2a9c1e · /activite · /parametres. The server answers index.html for any of them
 * (nginx.conf); the build writes one page per tool with its own title (vite.config.ts).
 */
export type Route =
  | { page: "overview" }
  | { page: "category"; category: Category }
  | { page: "format"; format: string }
  | { page: "formats" }
  | { page: "workflows" }
  | { page: "workflow"; id: string }
  | { page: "tool"; id: string }
  | { page: "activity" }
  | { page: "settings" };

export function parseRoute(path: string): Route {
  const [first = "", second] = path.replace(/^\/+|\/+$/g, "").split("/").map((part) => decodeURIComponent(part));
  const category = second ? categoryFromSlug(second) : undefined;
  if (first === "") return { page: "overview" };
  if (first === "categorie" && category) return { page: "category", category };
  if (first === "format" && second && formatsIn().includes(second)) return { page: "format", format: second };
  if (first === "formats") return { page: "formats" };
  if (first === "chaines") return { page: "workflows" };
  if (first === "chaine" && second) return { page: "workflow", id: second };
  if (first === "activite") return { page: "activity" };
  if (first === "parametres") return { page: "settings" };
  // Any other address goes to the tool view, which says when the tool does not exist.
  return { page: "tool", id: toolFromSlug(first) ?? first };
}

export function href(route: Route): string {
  switch (route.page) {
    case "overview":
      return "/";
    case "category":
      return `/categorie/${CATEGORY_SLUGS[route.category]}`;
    case "format":
      return `/format/${encodeURIComponent(route.format)}`;
    case "formats":
      return "/formats";
    case "workflows":
      return "/chaines";
    case "workflow":
      return `/chaine/${encodeURIComponent(route.id)}`;
    case "tool":
      return `/${encodeURIComponent(toolSlug(route.id))}`;
    case "activity":
      return "/activite";
    case "settings":
      return "/parametres";
  }
}

/** The hash addresses of the first versions (#/tool/pdf-merge), still in bookmarks and shared links. */
export function fromLegacyHash(hash: string): Route | undefined {
  if (!hash.startsWith("#/")) return undefined;
  const [, page = "", value = ""] = hash.slice(1).split("/");
  const decoded = decodeURIComponent(value);
  if (page === "tool" && decoded) return { page: "tool", id: decoded };
  if (page === "workflow" && decoded) return { page: "workflow", id: decoded };
  if (page === "category") return parseRoute(`/categorie/${CATEGORY_SLUGS[decoded as Category] ?? ""}`);
  const paths: Record<string, string> = { format: `/format/${value}`, formats: "/formats", workflows: "/chaines", activity: "/activite", settings: "/parametres" };
  return parseRoute(paths[page] ?? "/");
}

/** Fired after every route change (analytics listens to it too). */
export const ROUTE_CHANGE = "popstate";

function go(path: string): void {
  if (path === window.location.pathname) return;
  window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent(ROUTE_CHANGE));
}

export function navigate(route: Route): void {
  go(href(route));
}

/** Plain links to pages of the site change the route without reloading: dropped files and running jobs stay. */
function onLinkClick(event: MouseEvent): void {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target instanceof Element ? event.target.closest("a") : null;
  if (!link || link.target || link.hasAttribute("download") || link.origin !== window.location.origin) return;
  event.preventDefault();
  go(link.pathname);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => {
    const legacy = fromLegacyHash(window.location.hash);
    if (legacy) window.history.replaceState(null, "", href(legacy));
    return parseRoute(window.location.pathname);
  });
  useEffect(() => {
    const onChange = () => {
      setRoute(parseRoute(window.location.pathname));
      document.getElementById("main")?.scrollTo(0, 0);
    };
    window.addEventListener(ROUTE_CHANGE, onChange);
    document.addEventListener("click", onLinkClick);
    return () => {
      window.removeEventListener(ROUTE_CHANGE, onChange);
      document.removeEventListener("click", onLinkClick);
    };
  }, []);
  return route;
}
