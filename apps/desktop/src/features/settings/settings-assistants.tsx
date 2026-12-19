import { useEffect, useState } from "react";

import type { AssistantSummary } from "../../../contracts/assistants";
import type { ManagedSettingView } from "../../../contracts/managed-settings";
import { localizedText } from "../../../contracts/packages";
import { useTranslation, type MessageKey } from "../../i18n";
import { SettingsSelect, SettingsSwitch } from "./settings-controls";
import { SettingsGroup, SettingsRow } from "./settings-utils";

type Mode = "propose" | "delegate" | "never";
const MODES: readonly Mode[] = ["propose", "delegate", "never"];
const MODE_KEYS: Record<Mode, MessageKey> = {
  propose: "assistants.recognition.propose",
  delegate: "assistants.recognition.delegate",
  never: "assistants.recognition.never",
};

/**
 * Settings › Application › Assistants (issue #93): when Jarvis recognises that an assistant fits
 * the request, it proposes it, hands over directly, or never does; in general and per assistant.
 */
export function SettingsAssistants({
  settings,
  onChange,
}: {
  readonly settings: readonly ManagedSettingView[];
  readonly onChange: (key: string, value: boolean | string | readonly string[]) => void;
}) {
  const { t, locale } = useTranslation();
  const [assistants, setAssistants] = useState<readonly AssistantSummary[]>([]);
  useEffect(() => {
    window.piApp
      ?.getAssistants()
      .then((catalog) => setAssistants(catalog.assistants))
      .catch(() => setAssistants([]));
  }, []);

  const general = settings.find((setting) => setting.key === "assistants.recognition");
  const byAssistant = settings.find(
    (setting) => setting.key === "assistants.recognitionByAssistant",
  );
  const autoAccept = settings.find((setting) => setting.key === "assistants.lessons.autoAccept");
  if (!general || !byAssistant) return null;
  const entries = Array.isArray(byAssistant.value) ? (byAssistant.value as readonly string[]) : [];
  const modeOf = (id: string) =>
    entries.find((entry) => entry.startsWith(`${id}=`))?.slice(id.length + 1) ?? "";
  const setModeOf = (id: string, mode: string) =>
    onChange("assistants.recognitionByAssistant", [
      ...entries.filter((entry) => !entry.startsWith(`${id}=`)),
      ...(mode ? [`${id}=${mode}`] : []),
    ]);
  const modeOptions = MODES.map((mode) => ({ value: mode as string, label: t(MODE_KEYS[mode]) }));
  const lockNote = (setting: ManagedSettingView) =>
    setting.locked ? ` ${t("application.source.locked")}` : "";

  return (
    <SettingsGroup
      title={t("assistants.settings.title")}
      description={t("assistants.settings.description")}
    >
      <SettingsRow
        title={t("assistants.settings.recognition")}
        description={`${t("assistants.settings.recognitionHint")}${lockNote(general)}`}
      >
        <SettingsSelect
          label={t("assistants.settings.recognition")}
          value={String(general.value)}
          options={modeOptions}
          disabled={general.locked}
          onChange={(value) => onChange("assistants.recognition", value)}
        />
      </SettingsRow>
      {autoAccept ? (
        <SettingsRow
          title={t("assistants.settings.autoAccept")}
          description={`${t("assistants.settings.autoAcceptHint")}${lockNote(autoAccept)}`}
        >
          <SettingsSwitch
            label={t("assistants.settings.autoAccept")}
            checked={autoAccept.value === true}
            disabled={autoAccept.locked}
            onChange={(value) => onChange("assistants.lessons.autoAccept", value)}
          />
        </SettingsRow>
      ) : null}
      {assistants.map((assistant) => {
        const name = localizedText(assistant.name, locale);
        return (
          <SettingsRow
            key={assistant.id}
            title={`${assistant.icon ? `${assistant.icon} ` : ""}${name}`}
            description={`${localizedText(assistant.reason, locale)}${lockNote(byAssistant)}`}
          >
            <SettingsSelect
              label={t("assistants.settings.forAssistant", { name })}
              value={modeOf(assistant.id)}
              options={[{ value: "", label: t("assistants.recognition.default") }, ...modeOptions]}
              disabled={byAssistant.locked}
              onChange={(value) => setModeOf(assistant.id, value)}
            />
          </SettingsRow>
        );
      })}
    </SettingsGroup>
  );
}
