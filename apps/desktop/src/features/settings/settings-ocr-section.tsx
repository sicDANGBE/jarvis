import { useState } from "react";

import { OCR_PROTOCOLS } from "../../../contracts/ocr";
import { useTranslation, type MessageKey } from "../../i18n";
import { SettingsSelect, SettingsSwitch } from "./settings-controls";
import { SettingsGroup, SettingsRow } from "./settings-utils";
import { useManagedSettings } from "./use-managed-settings";
import { TextSetting } from "./settings-voice-section";

const FIELDS: readonly {
  readonly key: string;
  readonly title: MessageKey;
  readonly description: MessageKey;
  readonly placeholder: string;
}[] = [
  {
    key: "ocr.url",
    title: "ocr.url.title",
    description: "ocr.url.description",
    placeholder: "http://serveur:8000/v1",
  },
  {
    key: "ocr.model",
    title: "ocr.model.title",
    description: "ocr.model.description",
    placeholder: "allenai/olmOCR-2-7B-1025-FP8",
  },
  {
    key: "ocr.prompt",
    title: "ocr.prompt.title",
    description: "ocr.prompt.description",
    placeholder: "",
  },
  {
    key: "ocr.secret",
    title: "ocr.secret.title",
    description: "ocr.secret.description",
    placeholder: "",
  },
];

/**
 * Settings › Text recognition (issue #45): the OCR endpoint behind the agent's `ocr_read` tool
 * and the images given as text to models that do not read them.
 */
export function SettingsOcrSection() {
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
  const automatic = find("ocr.automatic");
  const protocol = find("ocr.protocol");
  const url = String(find("ocr.url")?.value ?? "");
  const local = /^https?:\/\/(localhost|127\.|\[::1\])/.test(url);

  return (
    <>
      <SettingsGroup title={t("ocr.group")} description={t("ocr.groupHelp")}>
        <SettingsRow title={t("ocr.protocol.title")} description={t("ocr.protocol.description")}>
          <SettingsSelect
            label={t("ocr.protocol.title")}
            value={String(protocol?.value ?? "chat")}
            disabled={!protocol || protocol.locked}
            options={OCR_PROTOCOLS.map((value) => ({
              value,
              label: t(value === "mistral" ? "ocr.protocol.mistral" : "ocr.protocol.chat"),
            }))}
            onChange={(value) => apply("ocr.protocol", value)}
          />
        </SettingsRow>
        {FIELDS.map((field) => {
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
        <SettingsRow title={t("ocr.automatic.title")} description={t("ocr.automatic.description")}>
          <SettingsSwitch
            label={t("ocr.automatic.title")}
            checked={automatic?.value === true}
            disabled={!automatic || automatic.locked}
            onChange={(value) => apply("ocr.automatic", value)}
          />
        </SettingsRow>
        {url && !local ? (
          <p className="app-config-message app-config-message--warning" data-testid="ocr-remote">
            {t("ocr.remoteNotice")}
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
