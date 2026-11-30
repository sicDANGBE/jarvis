import { useSyncExternalStore } from "react";

import type { AppFeatures } from "../../contracts/app-config";
import type { BuiltinToolKind } from "../../contracts/workbench";

/*
 * Features the agency's configuration turns on (issue #4), read once from the main process.
 * Until the answer arrives, and without a configuration, every tool is shown (developer mode),
 * so nothing flickers away in development builds. The main process enforces the same rule.
 */
let features: AppFeatures = { developerMode: true };
const listeners = new Set<() => void>();
let requested = false;

function load(): void {
  if (requested) return;
  requested = true;
  window.piApp
    ?.getAppFeatures?.()
    .then((next) => {
      features = next;
      for (const listener of listeners) listener();
    })
    .catch((error: unknown) => console.error("[renderer] getAppFeatures failed", error));
}

function subscribe(listener: () => void): () => void {
  load();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAppFeatures(): AppFeatures {
  return useSyncExternalStore(subscribe, () => features);
}

/** For handlers outside React rendering (shortcuts, palette actions). */
export function currentAppFeatures(): AppFeatures {
  load();
  return features;
}

/** Built-in tools shown without developer mode: the Files tool only. */
export function builtinToolAvailable(kind: BuiltinToolKind, current: AppFeatures): boolean {
  // The browser and diagrams are for everyone (#28, #29); review and terminal are developer tools.
  return current.developerMode || kind === "files" || kind === "browser" || kind === "drawio";
}
