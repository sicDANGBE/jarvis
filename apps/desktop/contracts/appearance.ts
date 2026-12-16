import { isThemeMode, isThemePresetId, type ThemeMode, type ThemePresetId } from "./desktop-state";
import { parseHex } from "./theme";

/*
 * Appearance settings (decision D23): everything the user may change about how Jarvis looks,
 * next to the light/dark mode and the colour palette. Pure data, shared by main and renderer.
 */

export const uiFontIds = [
  "geist",
  "inter",
  "ibm-plex-sans",
  "instrument-sans",
  "atkinson",
  "system",
] as const;
export const codeFontIds = ["geist-mono", "jetbrains-mono", "ibm-plex-mono", "system"] as const;
export const tintIds = ["neutral", "warm", "cool", "contrast"] as const;
export const densityIds = ["compact", "normal", "airy"] as const;
export const widthIds = ["narrow", "normal", "wide"] as const;
export const detailIds = ["summary", "commands", "all"] as const;

export type UiFontId = (typeof uiFontIds)[number];
export type CodeFontId = (typeof codeFontIds)[number];
export type TintId = (typeof tintIds)[number];
export type DensityId = (typeof densityIds)[number];
export type WidthId = (typeof widthIds)[number];
export type DetailId = (typeof detailIds)[number];

export interface AppearanceSettings {
  /** The user's accent, `#rrggbb`; null keeps the palette's own. */
  readonly accent: string | null;
  /** Background tint of the Jarvis palette. */
  readonly tint: TintId;
  readonly uiFont: UiFontId;
  readonly codeFont: CodeFontId;
  readonly uiSize: number;
  readonly chatSize: number;
  readonly codeSize: number;
  readonly density: DensityId;
  readonly width: WidthId;
  /** How much of the agent's work a reply shows. */
  readonly detail: DetailId;
  /** Time of each step, on the left of the conversation. */
  readonly timestamps: boolean;
  readonly reducedMotion: boolean;
}

export const sizeRanges = {
  uiSize: [12, 18],
  chatSize: [13, 22],
  codeSize: [11, 18],
} as const;
export type SizeKey = keyof typeof sizeRanges;

/** A complete look: what applying, saving, exporting and importing a preset carries. */
export interface AppearancePreset {
  readonly id: string;
  readonly name: string;
  readonly themeMode: ThemeMode;
  readonly palette: ThemePresetId;
  readonly settings: AppearanceSettings;
}

/** Persisted with the interface state. */
export interface AppearanceState {
  readonly settings: AppearanceSettings;
  /** Presets the user saved or imported. */
  readonly saved: readonly AppearancePreset[];
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  accent: null,
  tint: "neutral",
  uiFont: "geist",
  codeFont: "geist-mono",
  uiSize: 14,
  chatSize: 15,
  codeSize: 13,
  density: "normal",
  width: "normal",
  detail: "summary",
  timestamps: true,
  reducedMotion: false,
};

export const DEFAULT_APPEARANCE_STATE: AppearanceState = {
  settings: DEFAULT_APPEARANCE,
  saved: [],
};

export const accentChoices = [
  { id: "sapin", hex: "#1f5a49" },
  { id: "cobalt", hex: "#2456a6" },
  { id: "brique", hex: "#9a4a26" },
  { id: "prune", hex: "#7a3560" },
  { id: "ocre", hex: "#8a6410" },
  { id: "graphite", hex: "#3c423f" },
] as const;

export const builtinPresetIds = [
  "sapin",
  "encre",
  "terre",
  "nuit",
  "lecture",
  "contraste",
] as const;
export type BuiltinPresetId = (typeof builtinPresetIds)[number];

const builtin = (
  id: BuiltinPresetId,
  settings: Partial<AppearanceSettings>,
  themeMode: ThemeMode = "system",
): AppearancePreset => ({
  id,
  name: id,
  themeMode,
  palette: "jarvis",
  settings: { ...DEFAULT_APPEARANCE, ...settings },
});

/** The presets Jarvis ships; their names and descriptions live in the message catalogs. */
export const builtinPresets: readonly AppearancePreset[] = [
  builtin("sapin", {}),
  builtin("encre", {
    accent: "#2456a6",
    tint: "cool",
    uiFont: "ibm-plex-sans",
    codeFont: "ibm-plex-mono",
  }),
  builtin("terre", { accent: "#9a4a26", tint: "warm", uiFont: "instrument-sans" }),
  builtin("nuit", { uiSize: 13, chatSize: 14, codeSize: 12, density: "compact" }, "dark"),
  builtin(
    "lecture",
    {
      accent: "#2456a6",
      uiFont: "atkinson",
      uiSize: 16,
      chatSize: 19,
      codeSize: 15,
      density: "airy",
      width: "narrow",
    },
    "light",
  ),
  builtin(
    "contraste",
    {
      accent: "#0b3d91",
      tint: "contrast",
      uiFont: "atkinson",
      uiSize: 15,
      chatSize: 17,
      codeSize: 14,
    },
    "light",
  ),
];

/** Whether the current look is exactly this preset. */
export function matchesPreset(
  preset: AppearancePreset,
  current: Pick<AppearancePreset, "themeMode" | "palette" | "settings">,
): boolean {
  return (
    preset.themeMode === current.themeMode &&
    preset.palette === current.palette &&
    (Object.keys(DEFAULT_APPEARANCE) as (keyof AppearanceSettings)[]).every(
      (key) => preset.settings[key] === current.settings[key],
    )
  );
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function oneOf<T extends string>(values: readonly T[], value: unknown, fallback: T): T {
  return values.includes(value as T) ? (value as T) : fallback;
}

function size(key: SizeKey, value: unknown): number {
  const [min, max] = sizeRanges[key];
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : DEFAULT_APPEARANCE[key];
}

export function isAccent(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    parseHex(value);
    return true;
  } catch {
    return false;
  }
}

/** Reads settings of any origin (file, older version): an unknown value takes its default. */
export function toAppearanceSettings(value: unknown): AppearanceSettings {
  const from = record(value) ?? {};
  const base = DEFAULT_APPEARANCE;
  return {
    accent: isAccent(from.accent) ? from.accent.toLowerCase() : null,
    tint: oneOf(tintIds, from.tint, base.tint),
    uiFont: oneOf(uiFontIds, from.uiFont, base.uiFont),
    codeFont: oneOf(codeFontIds, from.codeFont, base.codeFont),
    uiSize: size("uiSize", from.uiSize),
    chatSize: size("chatSize", from.chatSize),
    codeSize: size("codeSize", from.codeSize),
    density: oneOf(densityIds, from.density, base.density),
    width: oneOf(widthIds, from.width, base.width),
    detail: oneOf(detailIds, from.detail, base.detail),
    timestamps: typeof from.timestamps === "boolean" ? from.timestamps : base.timestamps,
    reducedMotion:
      typeof from.reducedMotion === "boolean" ? from.reducedMotion : base.reducedMotion,
  };
}

const MAX_SAVED = 50;

function toPreset(value: unknown, index: number): AppearancePreset | undefined {
  const from = record(value);
  if (!from || typeof from.name !== "string" || !from.name.trim()) return undefined;
  return {
    id: typeof from.id === "string" && from.id ? from.id : `saved-${index}`,
    name: from.name.trim().slice(0, 60),
    themeMode: isThemeMode(from.themeMode) ? from.themeMode : "system",
    palette: isThemePresetId(from.palette) ? from.palette : "jarvis",
    settings: toAppearanceSettings(from.settings),
  };
}

export function toAppearanceState(value: unknown): AppearanceState {
  const from = record(value) ?? {};
  return {
    settings: toAppearanceSettings(from.settings),
    saved: (Array.isArray(from.saved) ? from.saved : [])
      .slice(0, MAX_SAVED)
      .flatMap((entry, index) => toPreset(entry, index) ?? []),
  };
}

const FILE_KIND = "jarvis-appearance";

/** The file a preset is exported to. */
export function serializePreset(preset: AppearancePreset): string {
  const { name, themeMode, palette, settings } = preset;
  return `${JSON.stringify({ kind: FILE_KIND, version: 1, name, themeMode, palette, settings }, null, 2)}\n`;
}

/** Reads an exported preset; undefined when the text is not one. */
export function parsePreset(text: string, id: string): AppearancePreset | undefined {
  try {
    const value = record(JSON.parse(text));
    if (value?.kind !== FILE_KIND) return undefined;
    return toPreset({ ...value, id }, 0);
  } catch {
    return undefined;
  }
}
