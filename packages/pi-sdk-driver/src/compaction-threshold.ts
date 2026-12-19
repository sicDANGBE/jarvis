/**
 * Compaction threshold chosen by the host.
 *
 * Pi compacts once the context passes `contextWindow - reserveTokens`. The host instead thinks in
 * an absolute threshold (for example 400k tokens): compact once the context passes the threshold,
 * or Pi's own trigger if that comes first. A per-model `compaction.modelOverrides` entry the user
 * wrote in Pi's settings keeps precedence: it is that model's own setting.
 *
 * The wrapper sits on the session's SettingsManager, so every compaction check Pi makes (before a
 * run, at agent end, the context meter) reads the same trigger. Compaction itself still runs in
 * the background as Pi runs it; messages sent meanwhile are queued.
 */
import type { SettingsManager } from "@earendil-works/pi-coding-agent";

type CompactionModel = Parameters<SettingsManager["getCompactionSettings"]>[0];

/** Pi passes its full model; the declared type only names provider and id. */
function contextWindowOf(model: CompactionModel): number | undefined {
  const window = (model as { readonly contextWindow?: unknown } | undefined)?.contextWindow;
  return typeof window === "number" ? window : undefined;
}

/** Threshold in tokens, read at every check; undefined keeps Pi's own trigger. */
export type CompactionThreshold = (model: CompactionModel) => number | undefined;

const WRAPPED = Symbol("jarvis.compactionThreshold");

type Wrappable = SettingsManager & { [WRAPPED]?: true };

export function applyCompactionThreshold(
  settingsManager: SettingsManager,
  threshold: CompactionThreshold | undefined,
): void {
  const target = settingsManager as Wrappable;
  if (!threshold || target[WRAPPED]) return;
  const original = settingsManager.getCompactionSettings.bind(settingsManager);
  target.getCompactionSettings = (model) => {
    const settings = original(model);
    return {
      ...settings,
      reserveTokens: compactionReserveTokens(
        settings.reserveTokens,
        contextWindowOf(model),
        hasModelOverride(settingsManager, model) ? undefined : threshold(model),
      ),
    };
  };
  target[WRAPPED] = true;
}

/** Reserve that makes Pi compact at `threshold`, never later than Pi's own trigger. */
export function compactionReserveTokens(
  piReserve: number,
  contextWindow: number | undefined,
  threshold: number | undefined,
): number {
  if (!contextWindow || !threshold || threshold <= 0) return piReserve;
  return Math.max(piReserve, contextWindow - threshold);
}

function hasModelOverride(settingsManager: SettingsManager, model: CompactionModel): boolean {
  if (!model) return false;
  const settings = settingsManager.getGlobalSettings() as {
    compaction?: { modelOverrides?: Record<string, { reserveTokens?: unknown }> };
  };
  const project = settingsManager.getProjectSettings() as typeof settings;
  const key = `${model.provider}/${model.id}`;
  return (
    project.compaction?.modelOverrides?.[key]?.reserveTokens !== undefined ||
    settings.compaction?.modelOverrides?.[key]?.reserveTokens !== undefined
  );
}
