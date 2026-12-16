import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  builtinPresets,
  matchesPreset,
  parsePreset,
  serializePreset,
  type AppearancePreset,
  type AppearanceState,
  type BuiltinPresetId,
} from "../../../contracts/appearance";
import { themeTokensFor, type ResolvedTheme } from "../../../contracts/theme";
import { useTranslation, type MessageKey } from "../../i18n";
import { uiFontFamily } from "../../ui/active-theme";
import { CloseIcon } from "../../ui/icons";

type Look = Pick<AppearancePreset, "themeMode" | "palette" | "settings">;

function previewVariant(preset: AppearancePreset, current: ResolvedTheme): ResolvedTheme {
  return preset.themeMode === "system" ? current : preset.themeMode;
}

/** The presets (issue #70): pick one, save the current look, export or import one as a file. */
export function AppearancePresets({
  appearance,
  look,
  variant,
  onApply,
  onChange,
}: {
  readonly appearance: AppearanceState;
  readonly look: Look;
  readonly variant: ResolvedTheme;
  readonly onApply: (look: Look, saved?: readonly AppearancePreset[]) => void;
  readonly onChange: (appearance: AppearanceState) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState<string | undefined>();
  const [error, setError] = useState(false);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const presets = [
    ...builtinPresets.map((preset) => ({
      preset,
      title: t(`appearance.preset.${preset.id as BuiltinPresetId}`),
      subtitle: t(`appearance.preset.${preset.id as BuiltinPresetId}.sub` as MessageKey),
      own: false,
    })),
    ...appearance.saved.map((preset) => ({
      preset,
      title: preset.name,
      subtitle: t("appearance.presets.mine"),
      own: true,
    })),
  ];
  const active = presets.find(({ preset }) => matchesPreset(preset, look));

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!name?.trim()) return;
    const preset = { ...look, id: crypto.randomUUID(), name: name.trim() };
    onChange({ ...appearance, saved: [...appearance.saved, preset] });
    setName(undefined);
  };
  const exportCurrent = () => {
    const title = active?.title ?? t("appearance.presets.current");
    const file = new Blob([serializePreset({ ...look, id: "", name: title })], {
      type: "application/json",
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = `jarvis-${title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-")}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  };
  const importFile = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    file.text().then(
      (text) => {
        const preset = parsePreset(text, crypto.randomUUID());
        setError(!preset);
        if (!preset) return;
        onApply(preset, [...appearance.saved, preset]);
      },
      () => setError(true),
    );
  };

  return (
    <section className="settings-section">
      <div className="settings-section__header">
        <h3 className="settings-section__title">
          {t("appearance.presets")}{" "}
          {active ? null : (
            <span className="resource-list__count">{t("appearance.presets.modified")}</span>
          )}
        </h3>
        <div className="appearance-presets__actions">
          <button
            className="button button--secondary"
            type="button"
            onClick={() => fileInput.current?.click()}
          >
            {t("appearance.presets.import")}
          </button>
          <button className="button button--secondary" type="button" onClick={exportCurrent}>
            {t("appearance.presets.export")}
          </button>
          <input
            ref={fileInput}
            accept="application/json,.json"
            aria-label={t("appearance.presets.import")}
            data-testid="appearance-import"
            hidden
            type="file"
            onChange={importFile}
          />
        </div>
      </div>
      <div className="appearance-presets" role="group" aria-label={t("appearance.presets")}>
        {presets.map(({ preset, title, subtitle, own }) => {
          const tokens = themeTokensFor(
            preset.palette,
            previewVariant(preset, variant),
            preset.settings,
          );
          return (
            <div className="appearance-preset" key={preset.id}>
              <button
                aria-label={title}
                aria-pressed={active?.preset.id === preset.id}
                className="appearance-preset__pick"
                type="button"
                onClick={() => onApply(preset)}
              >
                <span
                  aria-hidden="true"
                  className="appearance-preset__sample"
                  style={{
                    background: tokens["--main"],
                    color: tokens["--text-strong"],
                    fontFamily: uiFontFamily(preset.settings.uiFont),
                  }}
                >
                  <span>Aa</span>
                  <span
                    className="appearance-preset__accent"
                    style={{ background: tokens["--accent"] }}
                  />
                </span>
                <span className="appearance-preset__name">{title}</span>
                <span className="appearance-preset__sub">{subtitle}</span>
              </button>
              {own ? (
                <button
                  aria-label={t("appearance.presets.delete", { name: title })}
                  className="icon-button appearance-preset__delete"
                  type="button"
                  onClick={() =>
                    onChange({
                      ...appearance,
                      saved: appearance.saved.filter((entry) => entry.id !== preset.id),
                    })
                  }
                >
                  <CloseIcon />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      {error ? (
        <p className="app-config-message app-config-message--error" role="alert">
          {t("appearance.presets.importFailed")}
        </p>
      ) : null}
      {active ? null : name === undefined ? (
        <div>
          <button className="button button--secondary" type="button" onClick={() => setName("")}>
            {t("appearance.presets.save")}
          </button>
        </div>
      ) : (
        <form className="network-host-form appearance-presets__save" onSubmit={save}>
          <input
            aria-label={t("appearance.presets.saveName")}
            autoFocus
            className="settings-search"
            maxLength={60}
            placeholder={t("appearance.presets.saveName")}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <button className="button button--primary" disabled={!name.trim()} type="submit">
            {t("appearance.presets.confirmSave")}
          </button>
        </form>
      )}
    </section>
  );
}
