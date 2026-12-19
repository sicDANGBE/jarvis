import { useCallback, useEffect, useMemo, useState } from "react";

import type { BrowserConnection, BrowserProfile, BrowserSite } from "../../../contracts/browser";
import { useTranslation, type MessageKey } from "../../i18n";
import { SettingsGroup, SettingsRow } from "./settings-utils";

/**
 * The built-in browser's sign-ins (issue #80): the sites it is signed in to, their revocation,
 * and the import of a sign-in from one of the user's browsers, site by site. Names and counts
 * only: cookie values never reach this screen.
 */
export function SettingsBrowserConnections() {
  const { t, locale } = useTranslation();
  const messageOf = useErrorText();
  const [connections, setConnections] = useState<readonly BrowserConnection[]>([]);
  const [error, setError] = useState<string | undefined>();
  const [notice, setNotice] = useState<string | undefined>();
  const [importing, setImporting] = useState(false);

  const refresh = useCallback(() => {
    window.piApp
      ?.browserConnections()
      .then(setConnections)
      .catch((reason: unknown) => setError(messageOf(reason)));
  }, [messageOf]);
  useEffect(refresh, [refresh]);

  const revoke = (domain: string | null) => {
    setError(undefined);
    setNotice(undefined);
    window.piApp
      ?.browserRevoke(domain)
      .then(refresh)
      .catch((reason: unknown) => setError(messageOf(reason)));
  };

  return (
    <>
      <SettingsGroup
        title={t("settings.browser.title")}
        description={t("settings.browser.description")}
      >
        {connections.length === 0 ? (
          <SettingsRow title={t("settings.browser.empty")} />
        ) : (
          connections.map((connection) => (
            <SettingsRow
              key={connection.domain}
              title={connection.domain}
              description={
                connection.importedFrom
                  ? t("settings.browser.imported", {
                      from: connection.importedFrom,
                      date: new Date(connection.importedAt ?? "").toLocaleDateString(locale),
                    })
                  : t("settings.browser.signedIn")
              }
            >
              <button
                className="button button--secondary"
                type="button"
                aria-label={t("settings.browser.revoke", { site: connection.domain })}
                onClick={() => revoke(connection.domain)}
              >
                {t("settings.browser.revokeShort")}
              </button>
            </SettingsRow>
          ))
        )}
        <div className="settings-row browser-connections__actions">
          <button
            className="button button--secondary"
            type="button"
            aria-expanded={importing}
            onClick={() => {
              setNotice(undefined);
              setImporting((value) => !value);
            }}
          >
            {t("settings.browser.import")}
          </button>
          {connections.length > 0 ? (
            <button className="button button--secondary" type="button" onClick={() => revoke(null)}>
              {t("settings.browser.revokeAll")}
            </button>
          ) : null}
        </div>
      </SettingsGroup>
      {importing ? (
        <BrowserImport
          onDone={(message) => {
            setImporting(false);
            setNotice(message);
            refresh();
          }}
          onError={setError}
        />
      ) : null}
      {notice ? (
        <p className="app-config-message" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="app-config-message app-config-message--error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}

function BrowserImport({
  onDone,
  onError,
}: {
  readonly onDone: (message: string) => void;
  readonly onError: (message: string | undefined) => void;
}) {
  const { t } = useTranslation();
  const messageOf = useErrorText();
  const [profiles, setProfiles] = useState<readonly BrowserProfile[] | undefined>();
  const [profileId, setProfileId] = useState("");
  const [sites, setSites] = useState<readonly BrowserSite[] | undefined>();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    window.piApp
      ?.browserProfiles()
      .then((found) => {
        setProfiles(found);
        const first = found.find((profile) => !profile.unsupported) ?? found[0];
        if (first) setProfileId(first.id);
      })
      .catch((reason: unknown) => onError(messageOf(reason)));
  }, [onError, messageOf]);

  const profile = profiles?.find((entry) => entry.id === profileId);
  useEffect(() => {
    setSites(undefined);
    setChosen(new Set());
    if (!profile || profile.unsupported) return;
    onError(undefined);
    window.piApp
      ?.browserProfileSites(profile.id)
      .then(setSites)
      .catch((reason: unknown) => onError(messageOf(reason)));
  }, [profile, onError, messageOf]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (sites ?? []).filter((site) => !needle || site.domain.includes(needle));
  }, [sites, query]);

  const toggle = (domain: string) =>
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(domain)) next.delete(domain);
      else next.add(domain);
      return next;
    });

  const runImport = () => {
    if (!profile) return;
    setBusy(true);
    onError(undefined);
    window.piApp
      ?.browserImport(profile.id, [...chosen])
      .then((result) =>
        onDone(
          t("settings.browser.importDone", {
            count: String(result.cookies),
            sites: result.domains.join(", ") || "—",
          }),
        ),
      )
      .catch((reason: unknown) => onError(messageOf(reason)))
      .finally(() => setBusy(false));
  };

  if (profiles === undefined) return null;
  return (
    <SettingsGroup
      title={t("settings.browser.importTitle")}
      description={t("settings.browser.importDescription")}
    >
      {profiles.length === 0 ? (
        <SettingsRow title={t("settings.browser.noProfile")} />
      ) : (
        <>
          <SettingsRow title={t("settings.browser.profile")}>
            <select
              aria-label={t("settings.browser.profile")}
              className="settings-search"
              value={profileId}
              onChange={(event) => setProfileId(event.currentTarget.value)}
            >
              {profiles.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {`${entry.browser} — ${entry.name}`}
                </option>
              ))}
            </select>
          </SettingsRow>
          {profile?.unsupported ? (
            <SettingsRow title={messageOf(`browser-import:${profile.unsupported}`)} />
          ) : null}
          {sites && sites.length > 0 ? (
            <>
              <div className="settings-row">
                <input
                  aria-label={t("settings.browser.filter")}
                  className="settings-search"
                  placeholder={t("settings.browser.filter")}
                  spellCheck={false}
                  value={query}
                  onChange={(event) => setQuery(event.currentTarget.value)}
                />
              </div>
              <div className="browser-import__sites" data-testid="browser-import-sites">
                {shown.map((site) => (
                  <label key={site.domain} className="browser-import__site">
                    <input
                      type="checkbox"
                      checked={chosen.has(site.domain)}
                      onChange={() => toggle(site.domain)}
                    />
                    <span>{site.domain}</span>
                    <span className="browser-import__count">
                      {t("settings.browser.cookies", { count: String(site.cookies) })}
                    </span>
                  </label>
                ))}
              </div>
            </>
          ) : sites ? (
            <SettingsRow title={t("settings.browser.noSite")} />
          ) : null}
          <div className="settings-row browser-connections__actions">
            <button
              className="button button--primary"
              type="button"
              disabled={busy || chosen.size === 0}
              onClick={runImport}
            >
              {t("settings.browser.importChosen", { count: String(chosen.size) })}
            </button>
          </div>
        </>
      )}
    </SettingsGroup>
  );
}

const ERRORS: Readonly<Record<string, MessageKey>> = {
  keyring: "settings.browser.error.keyring",
  unreadable: "settings.browser.error.unreadable",
  windows: "settings.browser.error.windows",
  unsupported: "settings.browser.error.unsupported",
  "profile-gone": "settings.browser.error.profileGone",
  "no-site": "settings.browser.error.noSite",
};

/** The main process's message, or its translation when it is a known code. */
function useErrorText(): (reason: unknown) => string {
  const { t } = useTranslation();
  return useCallback(
    (reason: unknown) => {
      const message = (reason instanceof Error ? reason.message : String(reason)).replace(
        /^Error invoking remote method '[^']+': (\w*Error: )?/,
        "",
      );
      const key = ERRORS[/browser-import:([\w-]+)/.exec(message)?.[1] ?? ""];
      return key ? t(key) : message;
    },
    [t],
  );
}
