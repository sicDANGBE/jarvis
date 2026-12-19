import { useSyncExternalStore } from "react";

import type { AppFeatures } from "../../contracts/app-config";
import type { BuiltinPackageId } from "../../contracts/features";
import type { BuiltinToolKind } from "../../contracts/workbench";

/*
 * What the interface may show: the agency's configuration (issue #4), read once from the main
 * process, and the built-in packages the user switched off (issue #75), from the app state.
 * Until the answer arrives, and without a configuration, every tool is shown (developer mode),
 * so nothing flickers away in development builds. The main process enforces the same rules.
 */
export interface CurrentFeatures extends AppFeatures {
  readonly disabledPackages: readonly BuiltinPackageId[];
}

let features: CurrentFeatures = { developerMode: true, disabledPackages: [] };
const listeners = new Set<() => void>();
let requested = false;

function update(next: CurrentFeatures): void {
  features = next;
  for (const listener of listeners) listener();
}

function load(): void {
  if (requested) return;
  requested = true;
  window.piApp
    ?.getAppFeatures?.()
    .then((next) => update({ ...features, ...next }))
    .catch((error: unknown) => console.error("[renderer] getAppFeatures failed", error));
}

/** Keeps the module in step with the app state, for handlers outside React too. */
export function setDisabledPackages(disabledPackages: readonly BuiltinPackageId[]): void {
  if (disabledPackages.join() === features.disabledPackages.join()) return;
  update({ ...features, disabledPackages });
}

function subscribe(listener: () => void): () => void {
  load();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAppFeatures(): CurrentFeatures {
  return useSyncExternalStore(subscribe, () => features);
}

/** For handlers outside React rendering (shortcuts, palette actions). */
export function currentAppFeatures(): CurrentFeatures {
  load();
  return features;
}

/** The terminal, the review and worktrees are developer tools; the rest is for everyone. */
const DEVELOPER_PACKAGES: readonly BuiltinPackageId[] = ["terminal", "review", "worktrees"];

/** Whether the Packages page offers this function at all. */
export function packageOffered(id: BuiltinPackageId, current: CurrentFeatures): boolean {
  return current.developerMode || !DEVELOPER_PACKAGES.includes(id);
}

export function packageAvailable(id: BuiltinPackageId, current: CurrentFeatures): boolean {
  return !current.disabledPackages.includes(id) && packageOffered(id, current);
}

/** Whether a tool of the side panel shows; the Files tool always does. */
export function builtinToolAvailable(kind: BuiltinToolKind, current: CurrentFeatures): boolean {
  if (kind === "files") return true;
  const id = kind === "changes" ? "review" : kind === "office" ? "documents" : kind;
  return packageAvailable(id, current);
}
