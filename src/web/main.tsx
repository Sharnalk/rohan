import "./index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { TooltipProvider } from "@/components/ui/tooltip";
import { localePrefix, preferredLocale, RTL_LOCALES, splitLocale, startLocale } from "../i18n";
import { App } from "./App";
import { startAnalytics } from "./analytics";

// The home page opens in the visitor's language; any other address keeps the language it names.
if (window.location.pathname === "/") {
  const preferred = preferredLocale();
  if (localePrefix(preferred)) window.history.replaceState(null, "", `${localePrefix(preferred)}/${window.location.search}${window.location.hash}`);
}
const { locale } = splitLocale(window.location.pathname);
document.documentElement.lang = locale;
document.documentElement.dir = RTL_LOCALES.includes(locale) ? "rtl" : "ltr";
await startLocale(locale);

startAnalytics();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider delayDuration={300}>
      <App />
    </TooltipProvider>
  </StrictMode>,
);
