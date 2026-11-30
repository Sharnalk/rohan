import { useEffect, useState } from "react";
import { formatsIn } from "../operations/registry";
import type { Category } from "../operations/types";

/**
 * Hash routes, so that the static website needs no server rewrite rule:
 * #/ · #/category/video · #/formats · #/format/jpg · #/tool/pdf-merge · #/workflows · #/workflow/3f2a9c1e · #/activity · #/settings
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

const CATEGORIES = new Set(["documents", "video", "images", "audio", "data", "archives"]);

export function parseRoute(hash: string): Route {
  const [, page, value] = hash.replace(/^#/, "").split("/");
  if (page === "category" && value && CATEGORIES.has(value)) return { page: "category", category: value as Category };
  if (page === "format" && value && formatsIn().includes(value)) return { page: "format", format: value };
  if (page === "workflow" && value) return { page: "workflow", id: decodeURIComponent(value) };
  if (page === "formats" || page === "workflows") return { page };
  if (page === "tool" && value) return { page: "tool", id: decodeURIComponent(value) };
  if (page === "activity") return { page: "activity" };
  if (page === "settings") return { page: "settings" };
  return { page: "overview" };
}

export function href(route: Route): string {
  switch (route.page) {
    case "overview":
      return "#/";
    case "category":
      return `#/category/${route.category}`;
    case "format":
      return `#/format/${encodeURIComponent(route.format)}`;
    case "workflow":
      return `#/workflow/${encodeURIComponent(route.id)}`;
    case "tool":
      return `#/tool/${encodeURIComponent(route.id)}`;
    default:
      return `#/${route.page}`;
  }
}

export function navigate(route: Route): void {
  window.location.hash = href(route);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parseRoute(window.location.hash));
      document.getElementById("main")?.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}
