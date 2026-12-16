import {
  accentChoices,
  codeFontIds,
  DEFAULT_APPEARANCE,
  densityIds,
  detailIds,
  sizeRanges,
  tintIds,
  uiFontIds,
  widthIds,
  type AppearancePreset,
  type AppearanceSettings,
  type AppearanceState,
  type CodeFontId,
  type SizeKey,
  type UiFontId,
} from "../../../contracts/appearance";
import type { ThemeMode, ThemePresetId } from "../../../contracts/desktop-state";
import { AppearancePresets } from "./appearance-presets";
import {
  SettingsSegmented,
  SettingsSelect,
  SettingsSwitch,
  type SettingsSegmentedOption,
} from "./settings-controls";
import { SettingsGroup, SettingsRow } from "./settings-utils";
import { useEffect, useState, type CSSProperties } from "react";
import { themePreset, themePresets, themeSwatches, themeTokensFor } from "../../../contracts/theme";
import {
  LOCALES,
  useI18n,
  useTranslation,
  type LocalePreference,
  type MessageKey,
} from "../../i18n";
import { useActiveTheme } from "../../ui/active-theme";

interface SettingsAppearanceSectionProps {
  readonly themeMode: ThemeMode;
  readonly themePresetId: ThemePresetId;
  readonly appearance: AppearanceState;
  readonly onSetAppearance: (appearance: AppearanceState) => void;
  readonly onSetThemeMode: (mode: ThemeMode) => void;
  readonly onSetThemePresetId: (presetId: ThemePresetId) => void;
  readonly enableTransparency: boolean;
  readonly onSetEnableTransparency: (enabled: boolean) => void;
}

/** Preset copy lives in the message catalogs, so the picker reads in the chosen language. */
const PRESET_DESCRIPTION_KEYS: Readonly<Record<ThemePresetId, MessageKey>> = {
  jarvis: "settings.appearance.preset.jarvis",
  default: "settings.appearance.preset.default",
  catppuccin: "settings.appearance.preset.catppuccin",
  "tokyo-night": "settings.appearance.preset.tokyo-night",
  nord: "settings.appearance.preset.nord",
  dracula: "settings.appearance.preset.dracula",
  gruvbox: "settings.appearance.preset.gruvbox",
  github: "settings.appearance.preset.github",
  vscode: "settings.appearance.preset.vscode",
};

const FONT_NAMES: Readonly<Record<Exclude<UiFontId | CodeFontId, "system">, string>> = {
  geist: "Geist",
  inter: "Inter",
  "ibm-plex-sans": "IBM Plex Sans",
  "instrument-sans": "Instrument Sans",
  atkinson: "Atkinson Hyperlegible",
  "geist-mono": "Geist Mono",
  "jetbrains-mono": "JetBrains Mono",
  "ibm-plex-mono": "IBM Plex Mono",
};

export function SettingsAppearanceSection({
  themeMode,
  themePresetId,
  appearance,
  onSetAppearance,
  onSetThemeMode,
  onSetThemePresetId,
  enableTransparency,
  onSetEnableTransparency,
}: SettingsAppearanceSectionProps) {
  const { t, preference, setPreference } = useI18n();
  const { variant, tokens } = useActiveTheme();
  const { settings } = appearance;
  const set = (change: Partial<AppearanceSettings>) =>
    onSetAppearance({ ...appearance, settings: { ...settings, ...change } });
  const apply = (
    look: Pick<AppearancePreset, "themeMode" | "palette" | "settings">,
    saved = appearance.saved,
  ) => {
    onSetThemeMode(look.themeMode);
    onSetThemePresetId(look.palette);
    onSetAppearance({ settings: look.settings, saved });
  };
  const fontOptions = <T extends UiFontId | CodeFontId>(ids: readonly T[]) =>
    ids.map((id) => ({
      value: id,
      label: id === "system" ? t("appearance.font.system") : FONT_NAMES[id as "geist"],
    }));
  const choices = <T extends string>(ids: readonly T[], key: string) =>
    ids.map((id) => ({ value: id, label: t(`${key}.${id}` as MessageKey) }));
  const themeModes: readonly { readonly mode: ThemeMode; readonly label: MessageKey }[] = [
    { mode: "system", label: "settings.appearance.mode.system" },
    { mode: "light", label: "settings.appearance.mode.light" },
    { mode: "dark", label: "settings.appearance.mode.dark" },
  ];
  // Registered locales label themselves, so a new language needs no copy or edits here.
  const languageOptions: readonly SettingsSegmentedOption<LocalePreference>[] = [
    { value: "system", label: t("settings.appearance.language.system") },
    ...LOCALES.map((locale) => ({ value: locale.id, label: locale.label })),
  ];
  return (
    <>
      <AppearancePresets
        appearance={appearance}
        look={{ themeMode, palette: themePresetId, settings }}
        variant={variant}
        onApply={apply}
        onChange={onSetAppearance}
      />

      <AppearancePreview />

      <SettingsGroup>
        <SettingsRow
          title={t("settings.appearance.language.title")}
          description={t("settings.appearance.language.description")}
        >
          <SettingsSelect
            label={t("settings.appearance.language.label")}
            options={languageOptions}
            value={preference}
            onChange={setPreference}
          />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={t("settings.appearance.groupTheme")} plain>
        <div
          aria-label={t("settings.appearance.themeLabel")}
          className="theme-mode-tiles"
          role="radiogroup"
          style={tilePalette(themePresetId)}
        >
          {themeModes.map((option) => (
            <label className="theme-mode-tile" key={option.mode}>
              <input
                checked={themeMode === option.mode}
                name="theme-mode"
                type="radio"
                onChange={() => onSetThemeMode(option.mode)}
              />
              <span
                aria-hidden="true"
                className={`theme-mode-tile__preview theme-mode-tile__preview--${option.mode}`}
              >
                <span className="theme-mode-tile__window">
                  <span className="theme-mode-tile__line theme-mode-tile__line--title" />
                  <span className="theme-mode-tile__line" />
                  <span className="theme-mode-tile__line" />
                </span>
              </span>
              <span className="theme-mode-tile__label">{t(option.label)}</span>
            </label>
          ))}
        </div>
      </SettingsGroup>

      <SettingsGroup>
        <SettingsRow
          title={t("settings.appearance.colorPreset.title")}
          description={t(PRESET_DESCRIPTION_KEYS[themePreset(themePresetId).id])}
        >
          <span className="settings-preset-control">
            <span aria-hidden="true" className="settings-preset-swatches">
              {themeSwatches(themePresetId, variant).map((swatch, index) => (
                <span key={index} style={{ background: swatch }} />
              ))}
            </span>
            <SettingsSelect
              label={t("settings.appearance.colorPreset.label")}
              options={themePresets.map((preset) => ({ value: preset.id, label: preset.name }))}
              value={themePresetId}
              onChange={onSetThemePresetId}
            />
          </span>
        </SettingsRow>
        <SettingsRow
          title={t("appearance.accent")}
          description={t(
            settings.accent && tokens["--accent"] !== settings.accent
              ? "appearance.accent.adjusted"
              : "appearance.accent.hint",
          )}
        >
          <AccentPicker
            accent={settings.accent}
            ownPalette={themePreset(themePresetId).id === "jarvis"}
            paletteAccent={themeTokensFor(themePresetId, variant)["--accent"] ?? "#1f5a49"}
            onChange={(accent) => set({ accent })}
          />
        </SettingsRow>
        {themePreset(themePresetId).id === "jarvis" ? (
          <SettingsRow title={t("appearance.tint")}>
            <SettingsSegmented
              label={t("appearance.tint")}
              options={choices(tintIds, "appearance.tint")}
              value={settings.tint}
              onChange={(tint) => set({ tint })}
            />
          </SettingsRow>
        ) : null}
        <SettingsRow
          title={t("settings.appearance.transparency.title")}
          description={t("settings.appearance.transparency.description")}
        >
          <SettingsSwitch
            checked={enableTransparency}
            label={t("settings.appearance.transparency.label")}
            onChange={onSetEnableTransparency}
          />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={t("appearance.text")}>
        <SettingsRow title={t("appearance.uiFont")}>
          <SettingsSelect
            label={t("appearance.uiFont")}
            options={fontOptions(uiFontIds)}
            value={settings.uiFont}
            onChange={(uiFont) => set({ uiFont })}
          />
        </SettingsRow>
        <SettingsRow title={t("appearance.codeFont")}>
          <SettingsSelect
            label={t("appearance.codeFont")}
            options={fontOptions(codeFontIds)}
            value={settings.codeFont}
            onChange={(codeFont) => set({ codeFont })}
          />
        </SettingsRow>
        {(["uiSize", "chatSize", "codeSize"] as const).map((key) => (
          <SettingsRow key={key} title={t(`appearance.${key}`)}>
            <SizeSlider
              label={t(`appearance.${key}`)}
              sizeKey={key}
              value={settings[key]}
              onChange={(value) => set({ [key]: value })}
            />
          </SettingsRow>
        ))}
      </SettingsGroup>

      <SettingsGroup title={t("appearance.layout")}>
        <SettingsRow title={t("appearance.density")}>
          <SettingsSegmented
            label={t("appearance.density")}
            options={choices(densityIds, "appearance.density")}
            value={settings.density}
            onChange={(density) => set({ density })}
          />
        </SettingsRow>
        <SettingsRow title={t("appearance.width")}>
          <SettingsSegmented
            label={t("appearance.width")}
            options={choices(widthIds, "appearance.width")}
            value={settings.width}
            onChange={(width) => set({ width })}
          />
        </SettingsRow>
        <SettingsRow title={t("appearance.detail")}>
          <SettingsSegmented
            label={t("appearance.detail")}
            options={choices(detailIds, "appearance.detail")}
            value={settings.detail}
            onChange={(detail) => set({ detail })}
          />
        </SettingsRow>
        <SettingsRow
          title={t("appearance.timestamps")}
          description={t("appearance.timestamps.hint")}
        >
          <SettingsSwitch
            checked={settings.timestamps}
            label={t("appearance.timestamps")}
            onChange={(timestamps) => set({ timestamps })}
          />
        </SettingsRow>
        <SettingsRow title={t("appearance.reducedMotion")}>
          <SettingsSwitch
            checked={settings.reducedMotion}
            label={t("appearance.reducedMotion")}
            onChange={(reducedMotion) => set({ reducedMotion })}
          />
        </SettingsRow>
      </SettingsGroup>

      <div>
        <button
          className="button button--secondary"
          type="button"
          onClick={() =>
            apply({ themeMode: "system", palette: "jarvis", settings: DEFAULT_APPEARANCE })
          }
        >
          {t("appearance.reset")}
        </button>
      </div>
    </>
  );
}

/** The slider moves at once; the choice is saved when it settles. */
function SizeSlider({
  label,
  sizeKey,
  value,
  onChange,
}: {
  readonly label: string;
  readonly sizeKey: SizeKey;
  readonly value: number;
  readonly onChange: (value: number) => void;
}) {
  const [min, max] = sizeRanges[sizeKey];
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    if (draft === value) return undefined;
    const timer = setTimeout(() => onChange(draft), 120);
    return () => clearTimeout(timer);
  }, [draft, value, onChange]);
  return (
    <span className="appearance-size">
      <input
        aria-label={label}
        max={max}
        min={min}
        step={1}
        type="range"
        value={draft}
        onChange={(event) => setDraft(Number(event.currentTarget.value))}
      />
      <output>{draft} px</output>
    </span>
  );
}

function AccentPicker({
  accent,
  ownPalette,
  paletteAccent,
  onChange,
}: {
  readonly accent: string | null;
  /** The Jarvis palette's accent is Fir itself, the first of the choices. */
  readonly ownPalette: boolean;
  readonly paletteAccent: string;
  readonly onChange: (accent: string | null) => void;
}) {
  const { t } = useTranslation();
  const [custom, setCustom] = useState(accent ?? paletteAccent);
  useEffect(() => setCustom(accent ?? paletteAccent), [accent, paletteAccent]);
  useEffect(() => {
    if (custom === (accent ?? paletteAccent)) return undefined;
    const timer = setTimeout(() => onChange(custom), 150);
    return () => clearTimeout(timer);
  }, [custom, accent, paletteAccent, onChange]);
  const swatch = (label: string, value: string | null, color: string) => (
    <button
      aria-label={t("appearance.accent.named", { name: label })}
      aria-pressed={accent === value}
      className="appearance-accent__swatch"
      key={label}
      style={{ background: color }}
      title={label}
      type="button"
      onClick={() => onChange(value)}
    />
  );
  return (
    <span className="appearance-accent">
      {ownPalette ? null : (
        <>
          {swatch(t("appearance.accent.auto"), null, paletteAccent)}
          <span aria-hidden="true" className="appearance-accent__divider" />
        </>
      )}
      {accentChoices.map(({ id, hex }) =>
        swatch(t(`appearance.accent.${id}`), ownPalette && id === "sapin" ? null : hex, hex),
      )}
      <label className="appearance-accent__custom">
        <input
          aria-label={t("appearance.accent.custom")}
          type="color"
          value={custom}
          onChange={(event) => setCustom(event.currentTarget.value)}
        />
        <span>{custom}</span>
      </label>
    </span>
  );
}

/** A short exchange drawn with the real message styles, so every setting shows its effect. */
function AppearancePreview() {
  const { t } = useTranslation();
  return (
    <div aria-label={t("appearance.preview")} className="appearance-preview" role="img">
      <div className="timeline-item--user">
        <div className="timeline-item__bubble">
          <div className="message__content">{t("appearance.preview.user")}</div>
        </div>
      </div>
      <div className="message__content">
        <p>{t("appearance.preview.reply")}</p>
        <pre>
          <code>{"expect(res.status).toBe(200)"}</code>
        </pre>
      </div>
      <span className="button button--primary">{t("appearance.preview.action")}</span>
    </div>
  );
}

function tilePalette(presetId: ThemePresetId): CSSProperties {
  const light = themeTokensFor(presetId, "light");
  const dark = themeTokensFor(presetId, "dark");
  return {
    "--tile-light-bg": light["--sidebar"],
    "--tile-light-window": light["--main"],
    "--tile-light-line": light["--line-strong"],
    "--tile-dark-bg": dark["--sidebar"],
    "--tile-dark-window": dark["--main"],
    "--tile-dark-line": dark["--line-strong"],
  } as CSSProperties;
}
