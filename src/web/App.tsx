import { Activity, FileType, LayoutGrid, Workflow, Moon, Search, Settings, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import { CATEGORIES, getOperation } from "../operations/registry";
import { Brand, CATEGORY_ICONS } from "./components/brand";
import { CommandPalette } from "./components/command-palette";
import { href, type Route, useRoute } from "./router";
import { routeTitle } from "./seo";
import { useJobs } from "./state";
import { ActivityView } from "./views/activity-view";
import { CategoryView } from "./views/category-view";
import { FormatsView, FormatView } from "./views/format-view";
import { WorkflowsView, WorkflowView } from "./views/workflow-view";
import { OperationView } from "./views/operation-view";
import { Overview } from "./views/overview";
import { SettingsView } from "./views/settings-view";
import { TextToolView } from "./views/text-tool-view";

function useTheme(): [string, () => void] {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme ?? "dark");
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("rohan-theme", next);
    } catch {
      // Storage unavailable: the choice lasts until the page is closed.
    }
    setTheme(next);
  };
  return [theme, toggle];
}

function NavLink({ to, active, icon: Icon, children, badge }: { to: Route; active: boolean; icon: typeof Activity; children: string; badge?: number }) {
  return (
    <a
      href={href(to)}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        active && "bg-sidebar-accent font-medium text-sidebar-accent-foreground",
      )}
    >
      <Icon className="size-4 shrink-0 opacity-80" />
      <span className="flex-1 truncate">{children}</span>
      {badge ? <span className="caption rounded bg-primary/15 px-1.5 text-primary">{badge}</span> : null}
    </a>
  );
}

export function App() {
  const route = useRoute();
  useEffect(() => {
    document.title = routeTitle(route);
  }, [route]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [theme, toggleTheme] = useTheme();
  const jobs = useJobs();
  const running = jobs.filter((job) => job.state === "processing" || job.state === "queued").length;
  const tool = route.page === "tool" ? getOperation(route.id) : undefined;
  const activeCategory = route.page === "category" ? route.category : tool?.category;
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <div className="flex h-dvh overflow-hidden">
      <aside className="hidden w-[232px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex">
        <a href="/" className="flex h-14 items-center gap-2 px-4 text-sidebar-foreground">
          <Brand />
          <span className="caption mt-0.5">Tout entre. Tout ressort.</span>
        </a>
        <div className="px-3 pb-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex h-8 w-full items-center gap-2 rounded-md border border-sidebar-border bg-background/40 px-2.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground"
          >
            <Search className="size-3.5" />
            <span className="flex-1 text-left">Rechercher</span>
            <Kbd>{isMac ? "⌘" : "Ctrl"} K</Kbd>
          </button>
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3 py-1" aria-label="Navigation">
          <NavLink to={{ page: "overview" }} active={route.page === "overview"} icon={LayoutGrid}>Accueil</NavLink>
          <NavLink to={{ page: "formats" }} active={route.page === "formats" || route.page === "format"} icon={FileType}>Formats</NavLink>
          <NavLink to={{ page: "workflows" }} active={route.page === "workflows" || route.page === "workflow"} icon={Workflow}>Chaînes d'outils</NavLink>
          <p className="caption mt-4 mb-1 px-2.5">Outils</p>
          {CATEGORIES.map((category) => (
            <NavLink key={category.id} to={{ page: "category", category: category.id }} active={activeCategory === category.id} icon={CATEGORY_ICONS[category.id]}>
              {category.name}
            </NavLink>
          ))}
          <p className="caption mt-4 mb-1 px-2.5">Espace de travail</p>
          <NavLink to={{ page: "activity" }} active={route.page === "activity"} icon={Activity} badge={running}>Activité</NavLink>
          <NavLink to={{ page: "settings" }} active={route.page === "settings"} icon={Settings}>Paramètres</NavLink>
        </nav>
        <div className="flex items-center justify-between border-t border-sidebar-border px-4 py-3">
          <span className="caption">Local · Sans compte</span>
          <Button variant="ghost" size="icon-sm" onClick={toggleTheme} aria-label={theme === "dark" ? "Passer en thème clair" : "Passer en thème sombre"}>
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Phone and tablet header: the sidebar is hidden there. */}
        <header className="flex h-12 items-center justify-between border-b px-4 md:hidden">
          <a href="/"><Brand /></a>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" onClick={() => setPaletteOpen(true)} aria-label="Rechercher un outil"><Search /></Button>
            <Button variant="ghost" size="icon-sm" asChild aria-label="Activité"><a href="/activite"><Activity /></a></Button>
            <Button variant="ghost" size="icon-sm" onClick={toggleTheme} aria-label="Changer de thème">{theme === "dark" ? <Sun /> : <Moon />}</Button>
          </div>
        </header>
        <main id="main" className="flex-1 overflow-y-auto">
          {route.page === "overview" && <Overview onSearch={() => setPaletteOpen(true)} />}
          {route.page === "category" && <CategoryView category={route.category} />}
          {route.page === "format" && <FormatView format={route.format} />}
          {route.page === "formats" && <FormatsView />}
          {route.page === "workflows" && <WorkflowsView />}
          {route.page === "workflow" && <WorkflowView key={route.id} id={route.id} />}
          {route.page === "tool" && tool?.kind === "file" && <OperationView key={tool.id} operation={tool} />}
          {route.page === "tool" && tool?.kind === "text" && <TextToolView key={tool.id} operation={tool} />}
          {route.page === "tool" && !tool && <NotFound />}
          {route.page === "activity" && <ActivityView />}
          {route.page === "settings" && <SettingsView />}
        </main>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}

function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-6 py-24 text-center">
      <p className="caption">404</p>
      <h1 className="mt-2 text-xl font-semibold">Cet outil n'existe pas</h1>
      <p className="mt-2 text-sm text-muted-foreground">Il a peut-être été renommé. Cherchez-le avec Ctrl K.</p>
    </div>
  );
}
