import { useState, type FormEvent } from "react";
import { useTranslation } from "../../i18n";
import { SettingsBrowserConnections } from "./settings-browser-connections";
import { SettingsSwitch } from "./settings-controls";
import { SettingsGroup, SettingsRow } from "./settings-utils";
import { stringList, useManagedSettings } from "./use-managed-settings";

/** Settings › Network (issue #63): Internet as a whole, or site by site. */
export function SettingsNetworkSection() {
  const { t } = useTranslation();
  const { find, change } = useManagedSettings();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | undefined>();
  const internet = find("network.internet");
  const hostsSetting = find("network.hosts");
  const hosts = stringList(hostsSetting);

  const apply = (key: string, value: unknown): void => {
    setError(undefined);
    change(key, value).catch((reason: unknown) => {
      setError(
        reason instanceof Error
          ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
          : String(reason),
      );
    });
  };
  const addHost = (event: FormEvent) => {
    event.preventDefault();
    const host = draft
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "");
    if (!host) return;
    setDraft("");
    if (!hosts.includes(host)) apply("network.hosts", [...hosts, host]);
  };

  return (
    <>
      <SettingsGroup>
        <SettingsRow
          title={t("application.setting.internet.title")}
          description={t("application.setting.internet.description")}
        >
          <SettingsSwitch
            label={t("application.setting.internet.title")}
            checked={internet?.value === true}
            disabled={!internet || internet.locked}
            onChange={(value) => apply("network.internet", value)}
          />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup
        title={t("settings.network.hosts.title")}
        description={t("settings.network.hosts.description")}
      >
        {hosts.length === 0 ? (
          <SettingsRow title={t("settings.network.hosts.empty")} />
        ) : (
          hosts.map((host) => (
            <SettingsRow key={host} title={host}>
              <button
                className="button button--secondary"
                disabled={hostsSetting?.locked}
                type="button"
                aria-label={t("settings.network.hosts.remove", { host })}
                onClick={() =>
                  apply(
                    "network.hosts",
                    hosts.filter((entry) => entry !== host),
                  )
                }
              >
                {t("ui.remove")}
              </button>
            </SettingsRow>
          ))
        )}
        <form className="settings-row network-host-form" onSubmit={addHost}>
          <input
            aria-label={t("settings.network.hosts.label")}
            className="settings-search"
            placeholder="api.exemple.fr"
            spellCheck={false}
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
          <button className="button button--secondary" disabled={!draft.trim()} type="submit">
            {t("settings.network.hosts.add")}
          </button>
        </form>
      </SettingsGroup>
      <SettingsBrowserConnections />
      {error ? (
        <p className="app-config-message app-config-message--error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
