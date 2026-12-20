import { useEffect, useState } from "react";

import type { AppUpdateState } from "../../../contracts/account";
import { useTranslation, type MessageKey } from "../../i18n";

const STATUS_KEYS: Record<AppUpdateState["status"], MessageKey> = {
  idle: "account.update.status.idle",
  checking: "account.update.status.checking",
  "up-to-date": "account.update.status.upToDate",
  available: "account.update.status.available",
  downloading: "account.update.status.downloading",
  ready: "account.update.status.ready",
  installing: "account.update.status.installing",
  "no-source": "account.update.status.noSource",
  error: "account.update.status.error",
};

/** « Mises à jour » in « À propos » (issue #35): state, check now, update and restart. */
export function AppUpdateSection() {
  const { t } = useTranslation();
  const [state, setState] = useState<AppUpdateState | undefined>();
  useEffect(() => {
    const api = window.piApp;
    if (!api) return;
    api.getAppUpdateState().then(setState).catch(console.error);
    return api.onAppUpdateChanged(setState);
  }, []);
  if (!state) return null;

  const busy =
    state.status === "checking" || state.status === "downloading" || state.status === "installing";
  const offered = state.status === "available" || state.status === "ready";
  const progress =
    state.status === "downloading" ? Math.round((state.progress ?? 0) * 100) : undefined;
  const source =
    state.source === "github"
      ? t("account.update.source.github")
      : state.source === "server"
        ? t("account.update.source.server")
        : undefined;

  return (
    <section className="account-update" data-testid="app-update">
      <h3 className="account-dialog__subtitle">{t("account.update.title")}</h3>
      <p className="account-dialog__note" data-testid="app-update-status" aria-live="polite">
        {t(STATUS_KEYS[state.status], {
          version: state.version ?? "",
          current: state.currentVersion,
          progress: String(progress ?? 0),
        })}
        {source ? ` ${t("account.update.via", { source })}` : ""}
        {state.forced && offered ? ` ${t("account.update.forced")}` : ""}
      </p>
      {progress !== undefined ? (
        <progress className="account-update__progress" max={100} value={progress} />
      ) : null}
      {state.error ? (
        <p className="account-dialog__note account-update__error" data-testid="app-update-error">
          {state.error}
        </p>
      ) : null}
      {offered && state.notes ? (
        <pre className="account-update__notes" data-testid="app-update-notes">
          {state.notes}
        </pre>
      ) : null}
      <div className="account-update__actions">
        {offered ? (
          <button
            className="button button--primary"
            data-testid="app-update-install"
            disabled={busy}
            type="button"
            onClick={() => {
              window.piApp?.installAppUpdate().then(setState).catch(console.error);
            }}
          >
            {state.canInstall ? t("account.update.install") : t("account.update.download")}
          </button>
        ) : null}
        <button
          className="button button--secondary"
          data-testid="app-update-check"
          disabled={busy}
          type="button"
          onClick={() => {
            window.piApp?.checkAppUpdate().then(setState).catch(console.error);
          }}
        >
          {t("account.update.check")}
        </button>
      </div>
      <p className="account-dialog__note">
        {t("account.update.channel", { channel: state.channel })}
      </p>
    </section>
  );
}
