import { useSyncExternalStore } from "react";

/**
 * Favorite and recently chosen models (issue #86), as "provider/model". Kept in the renderer's
 * storage, which survives a restart and is shared by every window of the app.
 */
export interface ModelPreferences {
  readonly favorites: readonly string[];
  readonly recents: readonly string[];
}

const FAVORITES_KEY = "jarvis.models.favorites";
const RECENTS_KEY = "jarvis.models.recents";
export const MAX_RECENT_MODELS = 5;

export function modelKey(providerId: string, modelId: string): string {
  return `${providerId}/${modelId}`;
}

function readList(key: string): readonly string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? value.filter((entry) => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

let snapshot: ModelPreferences | undefined;
const listeners = new Set<() => void>();

function current(): ModelPreferences {
  snapshot ??= { favorites: readList(FAVORITES_KEY), recents: readList(RECENTS_KEY) };
  return snapshot;
}

function publish(next: ModelPreferences): void {
  snapshot = next;
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(next.favorites));
  localStorage.setItem(RECENTS_KEY, JSON.stringify(next.recents));
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another window changed them.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== FAVORITES_KEY && event.key !== RECENTS_KEY) return;
    snapshot = undefined;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function toggleFavoriteModel(key: string): void {
  const { favorites, recents } = current();
  publish({
    favorites: favorites.includes(key)
      ? favorites.filter((entry) => entry !== key)
      : [...favorites, key],
    recents,
  });
}

export function recordRecentModel(key: string): void {
  const { favorites, recents } = current();
  publish({
    favorites,
    recents: [key, ...recents.filter((entry) => entry !== key)].slice(0, MAX_RECENT_MODELS),
  });
}

export function useModelPreferences(): ModelPreferences {
  return useSyncExternalStore(subscribe, current);
}
