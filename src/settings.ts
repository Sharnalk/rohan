/**
 * User preferences kept in this browser (localStorage). Nothing is sent anywhere.
 * `allowServer`: consent to send files to the rohan processing server, for the few operations that
 * cannot run in a browser. Off by default.
 */

export interface Settings {
  allowServer: boolean;
}

const KEY = "rohan-settings";
const DEFAULTS: Settings = { allowServer: false };
const listeners = new Set<() => void>();

function read(): Settings {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>) };
  } catch {
    return DEFAULTS;
  }
}

let current = read();

export function getSettings(): Settings {
  return current;
}

export function updateSettings(change: Partial<Settings>): void {
  current = { ...current, ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Storage unavailable: the choice lasts until the page is closed.
  }
  for (const listener of listeners) listener();
}

export function subscribeSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
