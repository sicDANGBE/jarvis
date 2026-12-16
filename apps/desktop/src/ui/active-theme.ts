import { useSyncExternalStore } from "react";
import { isThemePresetId, type ThemePresetId } from "../../contracts/desktop-state";
import {
  DEFAULT_APPEARANCE,
  toAppearanceSettings,
  type AppearanceSettings,
  type CodeFontId,
  type DensityId,
  type UiFontId,
  type WidthId,
} from "../../contracts/appearance";
import {
  themePreset,
  themeTokensFor,
  type ResolvedTheme,
  type SyntaxThemeId,
  type ThemeTokens,
} from "../../contracts/theme";

/*
 * The one place the renderer's theme is applied. `applyTheme` writes every
 * derived token as a CSS variable; components that cannot read CSS (the
 * terminal, the syntax highlighter, extension views) subscribe with
 * `useActiveTheme`.
 */

export interface ActiveTheme {
  readonly presetId: ThemePresetId;
  readonly variant: ResolvedTheme;
  readonly tokens: ThemeTokens;
  readonly syntaxTheme: SyntaxThemeId;
  readonly appearance: AppearanceSettings;
}

const UI_FONTS: Readonly<Record<UiFontId, string>> = {
  geist: '"Geist Variable", system-ui, sans-serif',
  inter: '"Inter Variable", system-ui, sans-serif',
  "ibm-plex-sans": '"IBM Plex Sans Variable", system-ui, sans-serif',
  "instrument-sans": '"Instrument Sans Variable", system-ui, sans-serif',
  atkinson: '"Atkinson Hyperlegible Next Variable", system-ui, sans-serif',
  system: "system-ui, sans-serif",
};
const CODE_FONTS: Readonly<Record<CodeFontId, string>> = {
  "geist-mono": '"Geist Mono Variable", ui-monospace, monospace',
  "jetbrains-mono": '"JetBrains Mono Variable", ui-monospace, monospace',
  "ibm-plex-mono": '"IBM Plex Mono", ui-monospace, monospace',
  system: "ui-monospace, monospace",
};
const ROW_HEIGHTS: Readonly<Record<DensityId, number>> = { compact: 28, normal: 32, airy: 40 };
const TURN_GAPS: Readonly<Record<DensityId, number>> = { compact: 16, normal: 22, airy: 30 };
const WIDTHS: Readonly<Record<WidthId, string>> = {
  narrow: "640px",
  normal: "784px",
  wide: "1120px",
};

export function uiFontFamily(id: UiFontId): string {
  return UI_FONTS[id];
}

/** The CSS variables the appearance settings decide, beside the colours. */
export function appearanceTokens(settings: AppearanceSettings): Readonly<Record<string, string>> {
  return {
    "--font-ui": UI_FONTS[settings.uiFont],
    "--font-mono": CODE_FONTS[settings.codeFont],
    "--ui-scale": String(settings.uiSize / DEFAULT_APPEARANCE.uiSize),
    "--chat-size": `${settings.chatSize}px`,
    "--code-size": `${settings.codeSize}px`,
    // A row always holds a line of text at the chosen size.
    "--row-height": `${Math.max(ROW_HEIGHTS[settings.density], settings.uiSize * 2)}px`,
    "--turn-gap": `${TURN_GAPS[settings.density]}px`,
    "--conversation-width": WIDTHS[settings.width],
  };
}

const STYLE_ELEMENT_ID = "pi-theme";
// Remembers the last theme so the next launch paints it before state loads.
const LAST_THEME_KEY = "jarvis.last-theme";

let active: ActiveTheme = createActiveTheme("jarvis", "light", DEFAULT_APPEARANCE);
const listeners = new Set<() => void>();

export function applyTheme(
  presetId: ThemePresetId,
  variant: ResolvedTheme,
  appearance: AppearanceSettings = DEFAULT_APPEARANCE,
): void {
  const saved = JSON.stringify({ presetId, variant, appearance });
  const changed = saved !== JSON.stringify(pickSaved(active));
  if (changed || !styleElement()) {
    active = createActiveTheme(presetId, variant, appearance);
    writeTokens(active);
    for (const listener of listeners) listener();
  }
  try {
    localStorage.setItem(LAST_THEME_KEY, saved);
  } catch {
    // Storage can be unavailable; the next launch then starts from the default look.
  }
}

function pickSaved({ presetId, variant, appearance }: ActiveTheme) {
  return { presetId, variant, appearance };
}

/** Applies the look saved by the previous launch, or the default one. */
export function applyLastTheme(): void {
  let saved: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(localStorage.getItem(LAST_THEME_KEY) ?? "{}");
    if (typeof value === "object" && value !== null) saved = value as Record<string, unknown>;
  } catch {
    // Absent, unavailable, or written by an older version.
  }
  applyTheme(
    isThemePresetId(saved.presetId) ? saved.presetId : "jarvis",
    saved.variant === "dark" ? "dark" : "light",
    toAppearanceSettings(saved.appearance),
  );
}

export function useActiveTheme(): ActiveTheme {
  return useSyncExternalStore(subscribe, getActiveTheme);
}

export function getActiveTheme(): ActiveTheme {
  return active;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function createActiveTheme(
  presetId: ThemePresetId,
  variant: ResolvedTheme,
  appearance: AppearanceSettings,
): ActiveTheme {
  return {
    presetId,
    variant,
    tokens: themeTokensFor(presetId, variant, appearance),
    syntaxTheme: themePreset(presetId).variants[variant].syntaxTheme,
    appearance,
  };
}

function styleElement(): HTMLStyleElement | null {
  return document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
}

function writeTokens(theme: ActiveTheme): void {
  const root = document.documentElement;
  let element = styleElement();
  if (!element) {
    element = document.createElement("style");
    element.id = STYLE_ELEMENT_ID;
    document.head.append(element);
  }
  const declarations = Object.entries({ ...theme.tokens, ...appearanceTokens(theme.appearance) })
    .map(([name, value]) => `  ${name}: ${value};`)
    .join("\n");
  element.textContent = `:root:root {\n  color-scheme: ${theme.variant};\n${declarations}\n}\n`;
  root.classList.toggle("dark", theme.variant === "dark");
  root.dataset.themePreset = theme.presetId;
  root.dataset.density = theme.appearance.density;
  root.classList.toggle("reduce-motion", theme.appearance.reducedMotion);
}
