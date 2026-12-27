import { useEffect, useMemo, useState } from "react";

import type { AppConfigCheck, AppConfigState, InitServerView } from "../../../contracts/app-config";
import type { BackgroundTasksState } from "../../../contracts/ipc";
import type { ManagedSettingView } from "../../../contracts/managed-settings";
import { useTranslation, type MessageKey } from "../../i18n";
import { useAuthState } from "../auth/auth-gate";
import { AppConfigForm } from "./app-config-form";
import { parseConfigText, serializeConfig } from "./app-config-model";
import { SettingsSelect, SettingsSwitch } from "./settings-controls";
import { SettingsGroup, SettingsRow } from "./settings-utils";
import { SettingsSandboxFolders } from "./settings-sandbox-folders";
import { SettingsToolsGroups } from "./settings-tools-group";
import type { RuntimeSnapshot } from "@jarvis/session-driver/runtime-types";

/** Copy for each managed setting the main process knows (electron/jarvis/managed-settings.ts). */
const SETTING_COPY: Record<
  string,
  { readonly title: MessageKey; readonly description: MessageKey }
> = {
  "traces.internet.upload": {
    title: "application.setting.tracesUpload.title",
    description: "application.setting.tracesUpload.description",
  },
  "office.path": {
    title: "application.setting.officePath.title",
    description: "application.setting.officePath.description",
  },
  "context.compactionThreshold": {
    title: "application.setting.compaction.title",
    description: "application.setting.compaction.description",
  },
  "tasks.runWhenClosed": {
    title: "application.setting.runWhenClosed.title",
    description: "application.setting.runWhenClosed.description",
  },
};

/** Thresholds offered for background compaction; "" keeps the model's own trigger. */
const COMPACTION_THRESHOLDS: readonly string[] = ["100000", "200000", "400000", "800000", ""];

/** 400000 → "400k", 1000000 → "1M": the unit the context meter uses. */
function formatThreshold(value: string): string {
  const tokens = Number(value);
  return tokens >= 1_000_000 && tokens % 1_000_000 === 0
    ? `${tokens / 1_000_000}M`
    : tokens % 1000 === 0
      ? `${tokens / 1000}k`
      : String(tokens);
}

const SOURCE_KEYS: Record<ManagedSettingView["source"], MessageKey> = {
  agency: "application.source.agency",
  user: "application.source.user",
  jarvis: "application.source.jarvis",
};

const STATUS_KEYS: Record<AppConfigState["status"], MessageKey> = {
  loaded: "application.config.status.loaded",
  absent: "application.config.status.absent",
  invalid: "application.config.status.invalid",
  production: "application.config.status.production",
};

const SERVER_KEYS: Record<InitServerView["status"], MessageKey> = {
  ok: "application.server.ok",
  pending: "application.server.pending",
  stale: "application.server.stale",
  restricted: "application.server.restricted",
  denied: "application.server.denied",
  invalid: "application.server.invalid",
};

/** The agency's initialization server (issue #100): state, dates, last error, restart. */
function InitServerRow({
  server,
  restartRequired,
}: {
  readonly server: InitServerView;
  readonly restartRequired: boolean;
}) {
  const { t } = useTranslation();
  const date = (value: string) => new Date(value).toLocaleString();
  const details = [
    server.url,
    server.issuedAt && server.expiresAt
      ? t("application.server.validity", {
          issued: date(server.issuedAt),
          expires: date(server.expiresAt),
        })
      : undefined,
    server.lastSuccessAt
      ? t("application.server.lastSuccess", { at: date(server.lastSuccessAt) })
      : undefined,
    server.error,
  ].filter(Boolean);
  return (
    <SettingsRow title={t(SERVER_KEYS[server.status])} description={details.join(" — ")}>
      {restartRequired ? (
        <button
          className="button button--secondary"
          type="button"
          onClick={() => {
            window.piApp?.restartApp().catch(console.error);
          }}
        >
          {t("application.config.restart")}
        </button>
      ) : null}
    </SettingsRow>
  );
}

function errorMessage(reason: unknown): string {
  return reason instanceof Error
    ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
    : String(reason);
}

/**
 * Settings › Application (issue #43): the harness's managed settings with their source and lock,
 * and, in development builds for an administrator, the local configuration file itself.
 */
export function SettingsApplicationSection({
  runtime,
}: { readonly runtime?: RuntimeSnapshot } = {}) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<readonly ManagedSettingView[]>([]);
  const [config, setConfig] = useState<AppConfigState | undefined>();
  const [text, setText] = useState("");
  const [check, setCheck] = useState<AppConfigCheck | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [background, setBackground] = useState<BackgroundTasksState | undefined>();

  useEffect(() => {
    let active = true;
    Promise.all([window.piApp?.getManagedSettings(), window.piApp?.getAppConfig()])
      .then(([nextSettings, nextConfig]) => {
        if (!active) return;
        setSettings(nextSettings ?? []);
        if (nextConfig) {
          setConfig(nextConfig);
          setText(nextConfig.text);
        }
      })
      .catch((reason: unknown) => setError(errorMessage(reason)));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    window.piApp
      ?.getBackgroundTasks()
      .then((state) => active && setBackground(state))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const changeSetting = (key: string, value: boolean | string | readonly string[]) => {
    setError(undefined);
    window.piApp
      ?.setManagedSetting(key, value)
      .then(async (next) => {
        setSettings(next);
        if (key === "tasks.runWhenClosed") setBackground(await window.piApp?.getBackgroundTasks());
      })
      .catch((reason: unknown) => setError(errorMessage(reason)));
  };
  const backgroundNote = !background
    ? ""
    : !background.supported
      ? ` ${t("application.runWhenClosed.unsupported")}`
      : background.daemon
        ? ` ${t("application.runWhenClosed.active")}`
        : background.enabled
          ? ` ${t("application.runWhenClosed.fallback")}`
          : "";

  const chooseOfficeProgram = () => {
    setError(undefined);
    window.piApp
      ?.chooseOfficeProgram()
      .then((chosen) => {
        if (chosen) changeSetting("office.path", chosen);
      })
      .catch((reason: unknown) => setError(errorMessage(reason)));
  };
  const officePath = settings.find((setting) => setting.key === "office.path")?.value;

  const runCheck = async () => {
    setError(undefined);
    setSaved(false);
    const result = await window.piApp?.checkAppConfig(text);
    setCheck(result);
    return result;
  };

  const save = async () => {
    setBusy(true);
    try {
      const result = await runCheck();
      if (!result?.ok) return;
      const next = await window.piApp?.saveAppConfig(text);
      if (next) {
        setConfig(next);
        setText(next.text);
      }
      setSaved(true);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  const compactionOptions = (current: string) =>
    [...COMPACTION_THRESHOLDS, ...(COMPACTION_THRESHOLDS.includes(current) ? [] : [current])].map(
      (value) => ({
        value,
        label:
          value === ""
            ? t("application.setting.compaction.model")
            : t("application.setting.compaction.tokens", { tokens: formatThreshold(value) }),
      }),
    );

  const auth = useAuthState();
  // The network has its own page; sending traces needs an agency's server (issue #62).
  const visibleSettings = settings.filter(
    (setting) =>
      !setting.key.startsWith("network.") &&
      !setting.key.startsWith("sandbox.") &&
      !setting.key.startsWith("assistants.") &&
      !setting.key.startsWith("voice.") &&
      !setting.key.startsWith("ocr.") &&
      !setting.key.startsWith("mail.") &&
      (setting.key !== "tasks.runWhenClosed" || background?.supported !== false) &&
      setting.key !== "packages.catalogs" &&
      (setting.key !== "traces.internet.upload" || setting.source === "agency"),
  );
  const oidcUser = auth?.user?.source === "oidc" ? auth.user : undefined;
  const dirty = config !== undefined && text !== config.text;
  // The form edits the parsed text; while the advanced editor holds invalid JSON, it waits.
  const parsed = useMemo(() => parseConfigText(text), [text]);
  const editText = (next: string) => {
    setText(next);
    setCheck(undefined);
    setSaved(false);
  };

  return (
    <>
      {oidcUser ? (
        <SettingsGroup title={t("auth.session.title")}>
          <SettingsRow
            title={t("auth.session.signedInAs", {
              name: oidcUser.displayName,
              provider: oidcUser.providerLabel ?? "",
            })}
            description={t("auth.session.roles", { roles: (oidcUser.roles ?? []).join(", ") })}
          >
            <button
              className="button button--secondary"
              type="button"
              onClick={() => {
                window.piApp?.signOut().catch((reason: unknown) => setError(errorMessage(reason)));
              }}
            >
              {t("auth.signOut")}
            </button>
          </SettingsRow>
        </SettingsGroup>
      ) : null}

      <SettingsGroup
        title={t("application.settings.title")}
        description={t("application.settings.description")}
      >
        {visibleSettings.map((setting) => {
          const copy = SETTING_COPY[setting.key];
          const title = copy ? t(copy.title) : setting.key;
          const source = setting.locked
            ? t("application.source.locked")
            : t(SOURCE_KEYS[setting.source]);
          return (
            <SettingsRow
              key={setting.key}
              title={title}
              description={`${copy ? `${t(copy.description)} ` : ""}${source}${setting.key === "tasks.runWhenClosed" ? backgroundNote : ""}`}
            >
              {typeof setting.value === "boolean" ? (
                <SettingsSwitch
                  label={title}
                  checked={setting.value}
                  disabled={setting.locked}
                  onChange={(value) => changeSetting(setting.key, value)}
                />
              ) : setting.key === "context.compactionThreshold" ? (
                <SettingsSelect
                  label={title}
                  value={String(setting.value)}
                  options={compactionOptions(String(setting.value))}
                  disabled={setting.locked}
                  onChange={(value) => changeSetting(setting.key, value)}
                />
              ) : setting.key === "office.path" ? (
                <div className="settings-row__actions" data-testid="office-path">
                  <code>
                    {setting.value
                      ? String(setting.value)
                      : t("application.setting.officePath.auto")}
                  </code>
                  <button
                    type="button"
                    className="button button--secondary"
                    disabled={setting.locked}
                    onClick={chooseOfficeProgram}
                  >
                    {t("application.setting.officePath.choose")}
                  </button>
                  {setting.value ? (
                    <button
                      type="button"
                      className="button button--secondary"
                      disabled={setting.locked}
                      onClick={() => changeSetting("office.path", "")}
                    >
                      {t("application.setting.officePath.reset")}
                    </button>
                  ) : null}
                </div>
              ) : (
                <code>{JSON.stringify(setting.value)}</code>
              )}
            </SettingsRow>
          );
        })}
      </SettingsGroup>

      <SettingsSandboxFolders />

      {/* Remounted when the office suite changes, so its row shows the program now used. */}
      <SettingsToolsGroups key={String(officePath ?? "")} runtime={runtime} />

      {config ? (
        <SettingsGroup
          title={t("application.config.title")}
          description={t("application.config.description")}
        >
          {config.server ? null : (
            <SettingsRow
              title={t(STATUS_KEYS[config.status])}
              description={config.error ? `${config.path} — ${config.error}` : config.path}
            />
          )}
          {config.server ? (
            <InitServerRow restartRequired={config.restartRequired} server={config.server} />
          ) : null}
        </SettingsGroup>
      ) : null}

      {config?.editable && parsed ? (
        <AppConfigForm config={parsed} onChange={(next) => editText(serializeConfig(next))} />
      ) : null}

      {config?.editable ? (
        <SettingsGroup>
          <>
            {parsed ? null : (
              <p className="app-config-message app-config-message--warning">
                {t("application.config.unparsable")}
              </p>
            )}
            <details className="settings-row app-config-advanced">
              <summary>{t("application.config.advanced")}</summary>
              <textarea
                aria-label={t("application.config.editor")}
                className="app-config-editor"
                spellCheck={false}
                value={text}
                onChange={(event) => editText(event.target.value)}
              />
            </details>
            <div className="settings-row app-config-actions">
              <button
                className="button button--secondary"
                disabled={busy}
                type="button"
                onClick={() => {
                  runCheck().catch((reason: unknown) => setError(errorMessage(reason)));
                }}
              >
                {t("application.config.check")}
              </button>
              <button
                className="button button--primary"
                disabled={busy || (!dirty && config.exists)}
                type="button"
                onClick={() => {
                  save().catch(console.error);
                }}
              >
                {t("application.config.save")}
              </button>
              {config.restartRequired ? (
                <button
                  className="button button--secondary"
                  type="button"
                  onClick={() => {
                    window.piApp?.restartApp().catch(console.error);
                  }}
                >
                  {t("application.config.restart")}
                </button>
              ) : null}
            </div>
          </>
          {check?.ok === false ? (
            <p className="app-config-message app-config-message--error" role="alert">
              {check.error}
            </p>
          ) : null}
          {check?.ok
            ? check.warnings.map((warning) => (
                <p className="app-config-message app-config-message--warning" key={warning}>
                  {warning}
                </p>
              ))
            : null}
          {check?.ok && !saved ? (
            <p className="app-config-message" role="status">
              {t("application.config.valid")}
            </p>
          ) : null}
          {saved ? (
            <p className="app-config-message" role="status">
              {t("application.config.saved")}
            </p>
          ) : null}
        </SettingsGroup>
      ) : null}

      {error ? (
        <p className="app-config-message app-config-message--error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
