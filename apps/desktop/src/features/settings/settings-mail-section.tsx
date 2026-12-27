import { useState } from "react";

import { useTranslation, type MessageKey } from "../../i18n";
import { SettingsGroup, SettingsRow } from "./settings-utils";
import { useManagedSettings } from "./use-managed-settings";
import { TextSetting } from "./settings-voice-section";

const FIELDS: readonly {
  readonly key: string;
  readonly name: string;
  readonly placeholder: string;
}[] = [
  { key: "mail.address", name: "address", placeholder: "anne@agence.lan" },
  { key: "mail.imap", name: "imap", placeholder: "imaps://mail.agence.lan:993" },
  { key: "mail.smtp", name: "smtp", placeholder: "smtp://mail.agence.lan:587" },
  {
    key: "mail.caldav",
    name: "caldav",
    placeholder: "https://dav.agence.lan/calendars/anne/travail/",
  },
  { key: "mail.username", name: "username", placeholder: "" },
  { key: "mail.secret", name: "secret", placeholder: "messagerie" },
];

/**
 * Settings › Mail (issue #51): the agency's mail and calendar servers. The password stays in the
 * vault, under the name given here.
 */
export function SettingsMailSection() {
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

  return (
    <>
      <SettingsGroup title={t("mail.settings.group")} description={t("mail.settings.groupHelp")}>
        {FIELDS.map((field) => {
          const setting = find(field.key);
          const title = t(`mail.settings.${field.name}.title` as MessageKey);
          return (
            <SettingsRow
              key={field.key}
              title={title}
              description={t(`mail.settings.${field.name}.description` as MessageKey)}
            >
              <TextSetting
                label={title}
                value={String(setting?.value ?? "")}
                placeholder={field.placeholder}
                disabled={!setting || setting.locked}
                onSave={(value) => apply(field.key, value)}
              />
            </SettingsRow>
          );
        })}
      </SettingsGroup>
      {error ? (
        <p className="app-config-message app-config-message--error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
