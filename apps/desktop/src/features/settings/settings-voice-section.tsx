import { useEffect, useState } from "react";

import { DICTATION_PROTOCOLS } from "../../../contracts/dictation";
import { useTranslation } from "../../i18n";
import { SettingsSelect, SettingsSwitch } from "./settings-controls";
import { SettingsGroup, SettingsRow } from "./settings-utils";
import { useManagedSettings } from "./use-managed-settings";

const TEXT_FIELDS = [
  {
    key: "voice.transcription.url",
    title: "voice.url.title",
    description: "voice.url.description",
    placeholder: "http://serveur:8000/v1",
  },
  {
    key: "voice.transcription.model",
    title: "voice.model.title",
    description: "voice.model.description",
    placeholder: "openai/whisper-large-v3-turbo",
  },
  {
    key: "voice.transcription.language",
    title: "voice.language.title",
    description: "voice.language.description",
    placeholder: "fr",
  },
  {
    key: "voice.transcription.secret",
    title: "voice.secret.title",
    description: "voice.secret.description",
    placeholder: "",
  },
] as const;

/** A text setting, saved when the field loses focus or on Enter. */
function TextSetting({
  label,
  value,
  placeholder,
  disabled,
  onSave,
}: {
  readonly label: string;
  readonly value: string;
  readonly placeholder: string;
  readonly disabled: boolean;
  readonly onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const save = () => {
    if (draft.trim() !== value) onSave(draft.trim());
  };
  return (
    <input
      aria-label={label}
      className="settings-text-input settings-voice__input"
      disabled={disabled}
      placeholder={placeholder}
      spellCheck={false}
      value={draft}
      onBlur={save}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") save();
      }}
    />
  );
}

/**
 * Settings › Voice (issue #46): the speech-recognition endpoint behind the composer's microphone,
 * in either protocol — OpenAI transcriptions (Whisper…) or vLLM realtime (Voxtral Realtime).
 */
export function SettingsVoiceSection() {
  const { t } = useTranslation();
  const { find, change } = useManagedSettings();
  const [error, setError] = useState<string | undefined>();
  const apply = (key: string, value: unknown) => {
    setError(undefined);
    change(key, value).catch((reason: unknown) =>
      setError(
        reason instanceof Error
          ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
          : String(reason),
      ),
    );
  };
  const dictation = find("voice.dictation");
  const protocol = find("voice.transcription.protocol");
  const url = String(find("voice.transcription.url")?.value ?? "");
  const local = /^https?:\/\/(localhost|127\.|\[::1\])/.test(url);

  return (
    <>
      <SettingsGroup
        title={t("voice.dictation.group")}
        description={t("voice.dictation.groupHelp")}
      >
        <SettingsRow
          title={t("voice.dictation.title")}
          description={t("voice.dictation.description")}
        >
          <SettingsSwitch
            label={t("voice.dictation.title")}
            checked={dictation?.value === true}
            disabled={!dictation || dictation.locked}
            onChange={(value) => apply("voice.dictation", value)}
          />
        </SettingsRow>
        <SettingsRow
          title={t("voice.protocol.title")}
          description={t("voice.protocol.description")}
        >
          <SettingsSelect
            label={t("voice.protocol.title")}
            value={String(protocol?.value ?? "transcriptions")}
            disabled={!protocol || protocol.locked}
            options={DICTATION_PROTOCOLS.map((value) => ({
              value,
              label: t(
                value === "realtime" ? "voice.protocol.realtime" : "voice.protocol.transcriptions",
              ),
            }))}
            onChange={(value) => apply("voice.transcription.protocol", value)}
          />
        </SettingsRow>
        {TEXT_FIELDS.map((field) => {
          const setting = find(field.key);
          return (
            <SettingsRow key={field.key} title={t(field.title)} description={t(field.description)}>
              <TextSetting
                label={t(field.title)}
                value={String(setting?.value ?? "")}
                placeholder={field.placeholder}
                disabled={!setting || setting.locked}
                onSave={(value) => apply(field.key, value)}
              />
            </SettingsRow>
          );
        })}
        {url && !local ? (
          <p className="app-config-message app-config-message--warning" data-testid="voice-remote">
            {t("voice.remoteNotice")}
          </p>
        ) : null}
      </SettingsGroup>
      {error ? (
        <p className="app-config-message app-config-message--error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
