import { Activity, FileType, Languages, Workflow, Moon, Search, Settings, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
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
import { WorkflowGuide } from "./views/workflow-guide";
import { OperationView } from "./views/operation-view";
import { Overview } from "./views/overview";
import { SettingsView } from "./views/settings-view";
import { TextToolView } from "./views/text-tool-view";
import { type Locale, LOCALE_NAMES, LOCALES, locale, saveLocale, t } from "../i18n";

/** The system theme until the user picks one with the toggle (see public/theme-init.js). */
function useTheme(): [string, () => void] {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme ?? "light");
  useEffect(() => {
    // theme-init.js follows the system while nothing is saved: mirror its changes.
    const observer = new MutationObserver(() => setTheme(document.documentElement.dataset.theme ?? "light"));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem("rohan-theme", next);
    } catch {
      // Storage unavailable: the choice lasts until the page is closed.
    }
    document.documentElement.dataset.theme = next;
  };
  return [theme, toggle];
}

function NavLink({ to, active, icon: Icon, children, badge }: { to: Route; active: boolean; icon: typeof Activity; children: string; badge?: number }) {
  return (
    <a
      href={href(to)}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex h-9 items-center gap-2 rounded-md px-3 text-[13px] text-muted-foreground transition-colors hover:text-foreground",
        active && "text-foreground after:absolute after:inset-x-3 after:-bottom-[11px] after:h-px after:bg-primary after:shadow-[0_0_8px_var(--primary)]",
      )}
    >
      <Icon className="size-4 shrink-0" />
      <span className="max-lg:sr-only">{children}</span>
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
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur sm:px-6">
        <a href={href({ page: "overview" })} className="brand mr-2 flex items-center rounded-md p-1 transition-colors hover:text-primary">
          <Brand />
        </a>
        <nav className="flex flex-1 items-center gap-0.5" aria-label={t("Navigation")}>
          <NavLink to={{ page: "formats" }} active={route.page === "formats" || route.page === "format"} icon={FileType}>{t("Formats")}</NavLink>
          <NavLink to={{ page: "workflows" }} active={route.page === "workflows" || route.page === "workflow" || route.page === "guide"} icon={Workflow}>{t("Chaînes")}</NavLink>
          <NavLink to={{ page: "activity" }} active={route.page === "activity"} icon={Activity} badge={running}>{t("Activité")}</NavLink>
        </nav>
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          aria-label={t("Rechercher un outil")}
          className="flex h-8 items-center gap-2 rounded-md border bg-card/60 px-2.5 text-[13px] text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
        >
          <Search className="size-3.5" />
          <span className="max-sm:hidden">{t("Rechercher")}</span>
          <Kbd className="max-sm:hidden">{isMac ? "⌘" : "Ctrl"} K</Kbd>
        </button>
        <LocaleSelect route={route} />
        <Button variant="ghost" size="icon-sm" asChild aria-label={t("Paramètres")}>
          <a href={href({ page: "settings" })}><Settings /></a>
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={toggleTheme} aria-label={theme === "dark" ? t("Passer en thème clair") : t("Passer en thème sombre")}>
          {theme === "dark" ? <Sun /> : <Moon />}
        </Button>
      </header>

      <main id="main" className="flex-1 overflow-y-auto">
        {route.page === "overview" && <Overview onSearch={() => setPaletteOpen(true)} />}
        {route.page === "category" && <CategoryView category={route.category} />}
        {route.page === "format" && <FormatView format={route.format} />}
        {route.page === "formats" && <FormatsView />}
        {route.page === "workflows" && <WorkflowsView />}
        {route.page === "workflow" && <WorkflowView key={route.id} id={route.id} />}
        {route.page === "guide" && <WorkflowGuide />}
        {route.page === "tool" && tool?.kind === "file" && <OperationView key={tool.id} operation={tool} />}
        {route.page === "tool" && tool?.kind === "text" && <TextToolView key={tool.id} operation={tool} />}
        {route.page === "tool" && !tool && <NotFound />}
        {route.page === "activity" && <ActivityView />}
        {route.page === "settings" && <SettingsView />}
        <footer className="mx-auto mt-16 flex max-w-4xl flex-wrap items-center gap-x-5 gap-y-2 border-t px-4 py-6 text-[13px] text-muted-foreground sm:px-8">
          {CATEGORIES.map((category) => {
            const Icon = CATEGORY_ICONS[category.id];
            return (
              <a key={category.id} href={href({ page: "category", category: category.id })} className="flex items-center gap-1.5 hover:text-foreground">
                <Icon className="size-3.5" /> {category.name}
              </a>
            );
          })}
          <span className="caption ml-auto">{t("Local · Sans compte")}</span>
        </footer>
      </main>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}

/** The languages of the website: switching reloads the same page in the other language. */
/** The language picker: square menu, each language with its code; choosing one reloads the page in it. */
function LocaleSelect({ route }: { route: Route }) {
  return (
    <Select
      value={locale()}
      onValueChange={(value) => {
        const target = value as Locale;
        saveLocale(target);
        window.location.assign(href(route, target));
      }}
    >
      <SelectTrigger
        aria-label={t("Langue")}
        size="sm"
        className="gap-1.5 rounded-md border-0 bg-transparent px-2 text-[13px] text-muted-foreground shadow-none hover:text-foreground dark:bg-transparent dark:hover:bg-transparent"
      >
        <Languages className="size-4" />
        <SelectValue><span className="font-mono text-xs uppercase max-sm:sr-only">{locale()}</span></SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="end" className="min-w-48 rounded-none border border-border p-0 shadow-xl ring-0">
        <SelectGroup>
          <SelectLabel className="caption border-b px-3 py-2">{t("Langue")}</SelectLabel>
          {LOCALES.map((code) => (
            <SelectItem
              key={code}
              value={code}
              lang={code}
              className="rounded-none border-s-2 border-transparent py-2 ps-3 pe-8 data-[state=checked]:border-primary data-[state=checked]:bg-primary/8 data-[state=checked]:text-primary"
            >
              <span className="grid w-7 place-items-center border font-mono text-[10px] leading-5 uppercase">{code}</span>
              {LOCALE_NAMES[code]}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-6 py-24 text-center">
      <p className="caption">404</p>
      <h1 className="mt-2 text-xl font-semibold">{t("Cet outil n'existe pas")}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{t("Il a peut-être été renommé. Cherchez-le avec Ctrl K.")}</p>
    </div>
  );
}
