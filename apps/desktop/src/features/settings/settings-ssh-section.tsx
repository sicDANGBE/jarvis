import { useEffect, useId, useMemo, useState, type FormEvent } from "react";

import type {
  SshConfigOption,
  SshConfigState,
  SshHostEntry,
  SshTestResult,
} from "../../../contracts/ssh";
import { useTranslation } from "../../i18n";
import { SettingsGroup, SettingsRow } from "./settings-utils";

/** The options the form shows as fields; the others are listed as « Key value » rows. */
const FIELDS = ["HostName", "User", "Port", "IdentityFile", "ProxyJump"] as const;
type Field = (typeof FIELDS)[number];
/** Written by hand in the file only (see electron/remote/ssh-config.ts). */
const PROTECTED = new Set([
  "proxycommand",
  "localcommand",
  "permitlocalcommand",
  "knownhostscommand",
  "include",
  "host",
  "match",
]);

interface Draft {
  readonly originalAlias?: string;
  readonly alias: string;
  readonly fields: Readonly<Record<Field, string>>;
  readonly extra: readonly SshConfigOption[];
  readonly kept: readonly SshConfigOption[];
}

const EMPTY_FIELDS: Record<Field, string> = {
  HostName: "",
  User: "",
  Port: "",
  IdentityFile: "",
  ProxyJump: "",
};

function draftFor(host?: SshHostEntry): Draft {
  if (!host) return { alias: "", fields: EMPTY_FIELDS, extra: [], kept: [] };
  const fields = { ...EMPTY_FIELDS };
  const extra: SshConfigOption[] = [];
  const kept: SshConfigOption[] = [];
  for (const option of host.options) {
    const field = FIELDS.find((name) => name.toLowerCase() === option.key.toLowerCase());
    if (field && !fields[field]) fields[field] = option.value;
    else if (PROTECTED.has(option.key.toLowerCase())) kept.push(option);
    else extra.push(option);
  }
  const alias = host.patterns[0] ?? "";
  return { originalAlias: alias, alias, fields, extra, kept };
}

function optionValue(options: readonly SshConfigOption[], key: string): string | undefined {
  return options.find((option) => option.key.toLowerCase() === key.toLowerCase())?.value;
}

function errorText(reason: unknown): string {
  return reason instanceof Error
    ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
    : String(reason);
}

const OTHER = "\u0000other";

/**
 * A menu of known values (keys, hosts), « none », or « other » with a free field. A menu rather
 * than a <datalist>, whose popup closes the window under Electron on Linux.
 */
function ChoiceField({
  label,
  choices,
  noneLabel,
  placeholder,
  value,
  describedBy,
  onChange,
}: {
  readonly label: string;
  readonly choices: readonly { readonly value: string; readonly label: string }[];
  readonly noneLabel: string;
  readonly placeholder: string;
  readonly value: string;
  readonly describedBy?: string;
  readonly onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const known = value === "" || choices.some((choice) => choice.value === value);
  const [other, setOther] = useState(!known);
  const selected = other || !known ? OTHER : value;
  const id = useId();
  return (
    <div className="ssh-host-form__field">
      <label htmlFor={id}>{label}</label>
      <select
        aria-describedby={describedBy}
        className="settings-text-input"
        id={id}
        value={selected}
        onChange={(event) => {
          const next = event.currentTarget.value;
          setOther(next === OTHER);
          onChange(next === OTHER ? "" : next);
        }}
      >
        <option value="">{noneLabel}</option>
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
        <option value={OTHER}>{t("settings.ssh.other")}</option>
      </select>
      {selected === OTHER ? (
        <input
          aria-label={t("settings.ssh.otherValue", { field: label })}
          autoComplete="off"
          className="settings-text-input"
          placeholder={placeholder}
          spellCheck={false}
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      ) : null}
    </div>
  );
}

/**
 * Settings › SSH: the hosts of ~/.ssh/config (and the files it includes), each editable in a form
 * with its address, user, port, key and jump host; the user's key pairs; a connection test that
 * goes through the network gateway, so the user sees the attempt.
 */
export function SettingsSshSection() {
  const { t } = useTranslation();
  const [state, setState] = useState<SshConfigState | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [draft, setDraft] = useState<Draft | undefined>();
  const [tests, setTests] = useState<Readonly<Record<string, SshTestResult | "running">>>({});
  const [effective, setEffective] = useState<
    { readonly alias: string; readonly options: readonly SshConfigOption[] } | undefined
  >();
  const [keyName, setKeyName] = useState("");
  const [notice, setNotice] = useState<string | undefined>();

  const run = async (action: () => Promise<SshConfigState> | undefined): Promise<boolean> => {
    setError(undefined);
    setNotice(undefined);
    try {
      const next = await action();
      if (next) setState(next);
      return true;
    } catch (reason) {
      setError(errorText(reason));
      return false;
    }
  };

  useEffect(() => {
    let active = true;
    window.piApp
      ?.getSshConfig()
      .then((next) => {
        if (active) setState(next);
      })
      .catch((reason: unknown) => setError(errorText(reason)));
    return () => {
      active = false;
    };
  }, []);

  const aliases = useMemo(
    () =>
      (state?.hosts ?? [])
        .filter((host) => host.editable)
        .map((host) => host.patterns[0] ?? "")
        .filter(Boolean),
    [state],
  );

  const test = (alias: string) => {
    setTests((current) => ({ ...current, [alias]: "running" }));
    window.piApp
      ?.testSshHost(alias)
      .then((result) => setTests((current) => ({ ...current, [alias]: result })))
      .catch((reason: unknown) =>
        setTests((current) => ({ ...current, [alias]: { ok: false, message: errorText(reason) } })),
      );
  };

  const showEffective = (alias: string) => {
    if (effective?.alias === alias) {
      setEffective(undefined);
      return;
    }
    window.piApp
      ?.sshEffectiveOptions(alias)
      .then((options) => setEffective({ alias, options }))
      .catch((reason: unknown) => setError(errorText(reason)));
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const options = [
      ...FIELDS.filter((field) => draft.fields[field].trim()).map((field) => ({
        key: field,
        value: draft.fields[field].trim(),
      })),
      ...draft.extra.filter((option) => option.key.trim() || option.value.trim()),
    ];
    const saved = await run(() =>
      window.piApp?.saveSshHost({
        alias: draft.alias.trim(),
        ...(draft.originalAlias ? { originalAlias: draft.originalAlias } : {}),
        options,
      }),
    );
    if (saved) {
      setNotice(t("settings.ssh.saved", { alias: draft.alias.trim() }));
      setDraft(undefined);
    }
  };

  const remove = (alias: string) => {
    if (!window.confirm(t("settings.ssh.confirmDelete", { alias }))) return;
    run(() => window.piApp?.deleteSshHost(alias))
      .then((done) => {
        if (done) setNotice(t("settings.ssh.deleted", { alias }));
      })
      .catch(console.error);
  };

  const createKey = (event: FormEvent) => {
    event.preventDefault();
    const name = keyName.trim();
    run(() => window.piApp?.generateSshKey(name))
      .then((done) => {
        if (done) {
          setKeyName("");
          setNotice(t("settings.ssh.keyCreated", { name }));
        }
      })
      .catch(console.error);
  };

  const copyKey = (publicKey: string, name: string) => {
    navigator.clipboard
      .writeText(publicKey)
      .then(() => setNotice(t("settings.ssh.keyCopied", { name })))
      .catch((reason: unknown) => setError(errorText(reason)));
  };

  if (!state) {
    return error ? (
      <p className="app-config-message app-config-message--error" role="alert">
        {error}
      </p>
    ) : null;
  }

  const setField = (field: Field, value: string) =>
    setDraft((current) =>
      current ? { ...current, fields: { ...current.fields, [field]: value } } : current,
    );
  const setExtra = (index: number, option: SshConfigOption) =>
    setDraft((current) =>
      current
        ? { ...current, extra: current.extra.map((entry, at) => (at === index ? option : entry)) }
        : current,
    );

  const form = draft ? (
    <form
      aria-label={draft.originalAlias ? t("settings.ssh.editTitle") : t("settings.ssh.addTitle")}
      className="ssh-host-form"
      data-testid="ssh-host-form"
      onSubmit={(event) => {
        save(event).catch(console.error);
      }}
    >
      <h4 className="ssh-host-form__title">
        {draft.originalAlias
          ? t("settings.ssh.editHost", { alias: draft.originalAlias })
          : t("settings.ssh.addTitle")}
      </h4>
      <label className="ssh-host-form__field">
        <span>{t("settings.ssh.alias")}</span>
        <input
          autoComplete="off"
          className="settings-text-input"
          aria-describedby="ssh-alias-help"
          placeholder="serveur-projet"
          required
          spellCheck={false}
          value={draft.alias}
          onChange={(event) => {
            const alias = event.currentTarget.value;
            setDraft((current) => (current ? { ...current, alias } : current));
          }}
        />
      </label>
      <small className="ssh-host-form__help" id="ssh-alias-help">
        {t("settings.ssh.aliasHelp")}
      </small>
      <label className="ssh-host-form__field">
        <span>{t("settings.ssh.hostName")}</span>
        <input
          autoComplete="off"
          className="settings-text-input"
          placeholder="192.168.1.20"
          spellCheck={false}
          value={draft.fields.HostName}
          onChange={(event) => setField("HostName", event.currentTarget.value)}
        />
      </label>
      <div className="ssh-host-form__pair">
        <label className="ssh-host-form__field">
          <span>{t("settings.ssh.user")}</span>
          <input
            autoComplete="off"
            className="settings-text-input"
            spellCheck={false}
            value={draft.fields.User}
            onChange={(event) => setField("User", event.currentTarget.value)}
          />
        </label>
        <label className="ssh-host-form__field ssh-host-form__field--port">
          <span>{t("settings.ssh.port")}</span>
          <input
            className="settings-text-input"
            inputMode="numeric"
            pattern="[0-9]{1,5}"
            placeholder="22"
            value={draft.fields.Port}
            onChange={(event) => setField("Port", event.currentTarget.value)}
          />
        </label>
      </div>
      <ChoiceField
        choices={state.keys.map((key) => ({ value: `~/.ssh/${key.name}`, label: key.name }))}
        label={t("settings.ssh.identityFile")}
        noneLabel={t("settings.ssh.defaultKeys")}
        placeholder="~/.ssh/id_ed25519"
        value={draft.fields.IdentityFile}
        onChange={(value) => setField("IdentityFile", value)}
      />
      <ChoiceField
        choices={aliases
          .filter((alias) => alias !== draft.originalAlias)
          .map((alias) => ({ value: alias, label: alias }))}
        describedBy="ssh-proxyjump-help"
        label={t("settings.ssh.proxyJump")}
        noneLabel={t("settings.ssh.direct")}
        placeholder="alice@bastion.agence.lan"
        value={draft.fields.ProxyJump}
        onChange={(value) => setField("ProxyJump", value)}
      />
      <small className="ssh-host-form__help" id="ssh-proxyjump-help">
        {t("settings.ssh.proxyJumpHelp")}
      </small>
      <fieldset className="ssh-host-form__extra">
        <legend>{t("settings.ssh.otherOptions")}</legend>
        {draft.extra.map((option, index) => (
          <div className="ssh-host-form__option" key={index}>
            <input
              aria-label={t("settings.ssh.optionName", { index: index + 1 })}
              className="settings-text-input"
              placeholder="ServerAliveInterval"
              spellCheck={false}
              value={option.key}
              onChange={(event) =>
                setExtra(index, { key: event.currentTarget.value, value: option.value })
              }
            />
            <input
              aria-label={t("settings.ssh.optionValue", { index: index + 1 })}
              className="settings-text-input"
              placeholder="30"
              spellCheck={false}
              value={option.value}
              onChange={(event) =>
                setExtra(index, { key: option.key, value: event.currentTarget.value })
              }
            />
            <button
              aria-label={t("settings.ssh.removeOption", { index: index + 1 })}
              className="button button--secondary"
              type="button"
              onClick={() =>
                setDraft((current) =>
                  current
                    ? { ...current, extra: current.extra.filter((_, at) => at !== index) }
                    : current,
                )
              }
            >
              {t("settings.common.remove")}
            </button>
          </div>
        ))}
        <button
          className="button button--secondary"
          type="button"
          onClick={() =>
            setDraft((current) =>
              current ? { ...current, extra: [...current.extra, { key: "", value: "" }] } : current,
            )
          }
        >
          {t("settings.ssh.addOption")}
        </button>
        {draft.kept.length > 0 ? (
          <p className="settings-row__description">
            {t("settings.ssh.kept", {
              options: draft.kept.map((option) => option.key).join(", "),
            })}
          </p>
        ) : null}
      </fieldset>
      <div className="ssh-host-form__actions">
        <button
          className="button button--secondary"
          type="button"
          onClick={() => setDraft(undefined)}
        >
          {t("settings.common.cancel")}
        </button>
        <button className="button button--primary" disabled={!draft.alias.trim()} type="submit">
          {t("settings.ssh.save")}
        </button>
      </div>
    </form>
  ) : null;

  return (
    <>
      <SettingsGroup
        title={t("settings.ssh.hosts")}
        description={t("settings.ssh.hostsDescription", { path: state.configPath })}
      >
        {state.hosts.length === 0 ? <SettingsRow title={t("settings.ssh.noHosts")} /> : null}
        {state.hosts.map((host) => {
          const alias = host.patterns[0] ?? "";
          const label = `${host.kind === "match" ? "Match " : ""}${host.patterns.join(" ")}`;
          const address = optionValue(host.options, "HostName");
          const user = optionValue(host.options, "User");
          const port = optionValue(host.options, "Port");
          const summary = host.editable
            ? address
              ? `${user ? `${user}@` : ""}${address}${port ? `:${port}` : ""}`
              : t("settings.ssh.noAddress")
            : t("settings.ssh.readOnly", {
                file: host.file,
                line: host.line,
                options: host.options.map((option) => `${option.key} ${option.value}`).join(" · "),
              });
          const result = tests[alias];
          return (
            <div
              className="ssh-host"
              data-testid={`ssh-host-${label}`}
              key={`${host.file}:${host.line}`}
            >
              <SettingsRow title={label} description={summary}>
                {host.editable ? (
                  <div className="ssh-host__actions">
                    <button
                      aria-label={t("settings.ssh.testLabel", { alias })}
                      className="button button--secondary"
                      disabled={result === "running"}
                      type="button"
                      onClick={() => test(alias)}
                    >
                      {result === "running" ? t("settings.ssh.testing") : t("settings.ssh.test")}
                    </button>
                    <button
                      aria-expanded={effective?.alias === alias}
                      aria-label={t("settings.ssh.effectiveLabel", { alias })}
                      className="button button--secondary"
                      type="button"
                      onClick={() => showEffective(alias)}
                    >
                      {t("settings.ssh.effective")}
                    </button>
                    <button
                      aria-label={t("settings.ssh.editLabel", { alias })}
                      className="button button--secondary"
                      type="button"
                      onClick={() => setDraft(draftFor(host))}
                    >
                      {t("settings.common.edit")}
                    </button>
                    <button
                      aria-label={t("settings.ssh.deleteLabel", { alias })}
                      className="button button--secondary"
                      type="button"
                      onClick={() => remove(alias)}
                    >
                      {t("settings.common.remove")}
                    </button>
                  </div>
                ) : null}
              </SettingsRow>
              {result && result !== "running" ? (
                <p
                  className={`ssh-host__result${result.ok ? "" : " ssh-host__result--error"}`}
                  role={result.ok ? "status" : "alert"}
                >
                  {result.ok
                    ? t("settings.ssh.testOk", { alias, ms: result.durationMs })
                    : result.message}
                </p>
              ) : null}
              {effective?.alias === alias ? (
                <dl
                  className="ssh-host__effective"
                  aria-label={t("settings.ssh.effectiveLabel", { alias })}
                >
                  {effective.options
                    .filter((option) =>
                      [
                        "hostname",
                        "user",
                        "port",
                        "identityfile",
                        "proxyjump",
                        "proxycommand",
                      ].includes(option.key),
                    )
                    .map((option, index) => (
                      <div key={`${option.key}-${index}`}>
                        <dt>{option.key}</dt>
                        <dd>{option.value}</dd>
                      </div>
                    ))}
                </dl>
              ) : null}
              {draft?.originalAlias === alias ? form : null}
            </div>
          );
        })}
        {draft && !draft.originalAlias ? form : null}
        {!draft ? (
          <div className="settings-row">
            <button
              className="button button--primary"
              data-testid="ssh-add-host"
              type="button"
              onClick={() => setDraft(draftFor())}
            >
              {t("settings.ssh.add")}
            </button>
          </div>
        ) : null}
      </SettingsGroup>

      <SettingsGroup title={t("settings.ssh.keys")} description={t("settings.ssh.keysDescription")}>
        {state.keys.length === 0 ? <SettingsRow title={t("settings.ssh.noKeys")} /> : null}
        {state.keys.map((key) => (
          <SettingsRow key={key.path} title={key.name} description={`${key.type} · ${key.path}`}>
            <button
              aria-label={t("settings.ssh.copyKeyLabel", { name: key.name })}
              className="button button--secondary"
              type="button"
              onClick={() => copyKey(key.publicKey, key.name)}
            >
              {t("settings.ssh.copyKey")}
            </button>
          </SettingsRow>
        ))}
        <form className="settings-row vault-form" onSubmit={createKey}>
          <input
            aria-label={t("settings.ssh.keyName")}
            autoComplete="off"
            className="settings-search"
            placeholder="id_ed25519_projet"
            spellCheck={false}
            value={keyName}
            onChange={(event) => setKeyName(event.currentTarget.value)}
          />
          <button className="button button--secondary" disabled={!keyName.trim()} type="submit">
            {t("settings.ssh.createKey")}
          </button>
        </form>
      </SettingsGroup>

      <div aria-live="polite" className="ssh-messages">
        {error ? (
          <p className="app-config-message app-config-message--error" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="app-config-message" role="status">
            {notice}
          </p>
        ) : null}
      </div>
    </>
  );
}
