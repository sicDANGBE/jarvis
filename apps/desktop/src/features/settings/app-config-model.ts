/**
 * The configuration form edits the parsed JSON object directly, so fields the form does not show
 * (and their order) survive a save. The main process validates the result before writing it.
 */
export type RawConfig = Readonly<Record<string, unknown>>;

export const EGRESS_MODES = ["intranet", "allowlist", "deny-all", "open"] as const;
export type EgressMode = (typeof EGRESS_MODES)[number];

/** Managed settings the form administers (electron/jarvis/managed-settings.ts). */
export const ADMINISTERED_SETTINGS = ["network.internet", "traces.internet.upload"] as const;
export type AdministeredSetting = (typeof ADMINISTERED_SETTINGS)[number];

/** How the agency administers one setting: not at all, a default (maybe locked), or a value. */
export type SettingPolicy =
  | { readonly kind: "none" }
  | { readonly kind: "default"; readonly value: boolean; readonly locked: boolean }
  | { readonly kind: "imposed"; readonly value: boolean };

export interface LlmModelEntry {
  readonly id: string;
  readonly label?: string;
  readonly contextWindow?: number;
  readonly maxOutputTokens?: number;
  readonly reasoning?: boolean;
  readonly images?: boolean;
}

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseConfigText(text: string): RawConfig | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export function serializeConfig(config: RawConfig): string {
  return `${JSON.stringify(config, null, 2)}\n`;
}

export function getPath(config: RawConfig, path: readonly string[]): unknown {
  let current: unknown = config;
  for (const key of path) {
    if (!isRecord(current)) return undefined;
    current = current[key];
  }
  return current;
}

/**
 * Returns a copy with `path` set to `value`; `undefined` removes the key, and objects left empty
 * by a removal are removed too, so clearing a field leaves no `{}` behind.
 */
export function setPath(config: RawConfig, path: readonly string[], value: unknown): RawConfig {
  const [key, ...rest] = path;
  if (key === undefined) return config;
  const next: Record<string, unknown> = { ...config };
  const child =
    rest.length === 0 ? value : setPath(isRecord(next[key]) ? next[key] : {}, rest, value);
  if (
    child === undefined ||
    (rest.length > 0 && isRecord(child) && Object.keys(child).length === 0)
  ) {
    delete next[key];
  } else {
    next[key] = child;
  }
  return next;
}

export function stringList(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

export function egressMode(config: RawConfig): EgressMode {
  const mode = getPath(config, ["egress", "mode"]);
  return EGRESS_MODES.find((candidate) => candidate === mode) ?? "intranet";
}

export function settingPolicy(config: RawConfig, key: AdministeredSetting): SettingPolicy {
  const entry = getPath(config, ["settings", key]);
  if (!isRecord(entry)) return { kind: "none" };
  if (typeof entry.value === "boolean") return { kind: "imposed", value: entry.value };
  if (typeof entry.default === "boolean") {
    return { kind: "default", value: entry.default, locked: entry.locked === true };
  }
  return { kind: "none" };
}

export function withSettingPolicy(
  config: RawConfig,
  key: AdministeredSetting,
  policy: SettingPolicy,
): RawConfig {
  const entry =
    policy.kind === "none"
      ? undefined
      : policy.kind === "imposed"
        ? { value: policy.value }
        : { default: policy.value, ...(policy.locked ? { locked: true } : {}) };
  return setPath(config, ["settings", key], entry);
}

export function llmModels(config: RawConfig): readonly LlmModelEntry[] {
  const models = getPath(config, ["llm", "models"]);
  if (!Array.isArray(models)) return [];
  return models.filter(isRecord).map((model) => ({
    id: typeof model.id === "string" ? model.id : "",
    ...(typeof model.label === "string" ? { label: model.label } : {}),
    ...(typeof model.contextWindow === "number" ? { contextWindow: model.contextWindow } : {}),
    ...(typeof model.maxOutputTokens === "number"
      ? { maxOutputTokens: model.maxOutputTokens }
      : {}),
    ...(model.reasoning === true ? { reasoning: true } : {}),
    ...(model.images === true ? { images: true } : {}),
  }));
}

export function llmProviderId(config: RawConfig): string {
  const id = getPath(config, ["llm", "providerId"]);
  return typeof id === "string" && id ? id : "agence";
}

/** Patterns the "allowed models" tiles offer: the gateway as a whole, then each of its models. */
export function modelPatternSuggestions(config: RawConfig): readonly string[] {
  if (!isRecord(getPath(config, ["llm"]))) return [];
  const provider = llmProviderId(config);
  return [
    `${provider}:*`,
    ...llmModels(config)
      .filter((model) => model.id)
      .map((model) => `${provider}:${model.id}`),
  ];
}

function matches(pattern: string, value: string): boolean {
  return pattern.endsWith("*") ? value.startsWith(pattern.slice(0, -1)) : pattern === value;
}

/** Concrete models a default can be chosen from: gateway models covered by `allowed`. */
export function defaultModelChoices(config: RawConfig): readonly string[] {
  const allowed = stringList(getPath(config, ["models", "allowed"]));
  const concrete = new Set<string>([
    ...modelPatternSuggestions(config).filter((ref) => !ref.endsWith("*")),
    ...allowed.filter((ref) => !ref.endsWith("*")),
  ]);
  return [...concrete].filter((ref) => allowed.some((pattern) => matches(pattern, ref)));
}

/** A positive integer typed in a field, or undefined when empty or invalid. */
export function positiveIntegerInput(text: string): number | undefined {
  const value = Number(text.trim());
  return text.trim() && Number.isInteger(value) && value > 0 ? value : undefined;
}
