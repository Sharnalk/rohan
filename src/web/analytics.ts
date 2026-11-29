/**
 * Anonymous audience measure with Umami (self-hosted by the website owner): no cookie, honours Do Not Track.
 * Off unless the build sets VITE_UMAMI_SRC (script URL) and VITE_UMAMI_ID (website id): a build without them,
 * like one from this repository, sends nothing. Never a file name or content: only the page and the tool id.
 */

const SCRIPT = import.meta.env.VITE_UMAMI_SRC as string | undefined;
const WEBSITE = import.meta.env.VITE_UMAMI_ID as string | undefined;
// Umami's own opt-out key: its script sends nothing while it is set.
const OPT_OUT_KEY = "umami.disabled";

type Payload = Record<string, string | number>;
declare global {
  interface Window {
    umami?: { track(event?: string | ((props: Payload) => Payload), data?: Payload): void };
  }
}

export const analyticsEnabled = Boolean(SCRIPT && WEBSITE);

export function startAnalytics(): void {
  if (!analyticsEnabled) return;
  const script = document.createElement("script");
  script.defer = true;
  script.src = SCRIPT!;
  script.dataset.websiteId = WEBSITE;
  script.dataset.autoTrack = "false"; // hash routes: pages are sent below
  script.dataset.doNotTrack = "true";
  script.onload = trackPage;
  document.head.append(script);
  window.addEventListener("hashchange", trackPage);
}

/** Sends the hash route as the page ("/tool/pdf-merge"). */
function trackPage(): void {
  window.umami?.track((props) => ({ ...props, url: window.location.hash.replace(/^#/, "") || "/" }));
}

export function trackEvent(name: string, data: Payload): void {
  window.umami?.track(name, data);
}

export function analyticsAllowed(): boolean {
  try {
    return localStorage.getItem(OPT_OUT_KEY) === null;
  } catch {
    return false;
  }
}

export function allowAnalytics(allowed: boolean): void {
  try {
    if (allowed) localStorage.removeItem(OPT_OUT_KEY);
    else localStorage.setItem(OPT_OUT_KEY, "1");
  } catch {
    // Storage blocked: Umami cannot read it either, nothing to change.
  }
}
