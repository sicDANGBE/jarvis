import type { ReactNode } from "react";
import type { StartupDiagnostic } from "../../contracts/desktop-state";
import { useTranslation, type MessageKey } from "../i18n";

/** The banner listing saved workspaces that could not be refreshed at startup. */
export function StartupDiagnosticsNotice({
  diagnostics,
}: {
  readonly diagnostics: readonly StartupDiagnostic[];
}) {
  const { t } = useTranslation();
  if (diagnostics.length === 0) return null;
  return (
    <div className="startup-diagnostics" role="status" data-testid="startup-diagnostics">
      <strong>{t("app.startupDiagnostics.title")}</strong>
      <span>
        {diagnostics
          .map((diagnostic) => {
            const workspaceName = diagnostic.workspacePath?.split(/[\\/]/).filter(Boolean).at(-1);
            return workspaceName
              ? t("app.startupDiagnostics.unavailable", { name: workspaceName })
              : diagnostic.message;
          })
          .join(" ")}
      </span>
    </div>
  );
}

/** Shown on a session written by a newer pi, whose entries this build may not render. */
export function SchemaSkewNotice({ onDismiss }: { readonly onDismiss: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="schema-skew-notice" role="status" data-testid="schema-skew-notice">
      <span className="schema-skew-notice__text">{t("app.schemaSkew.body")}</span>
      <button
        type="button"
        className="schema-skew-notice__dismiss"
        aria-label={t("app.schemaSkew.dismissLabel")}
        onClick={onDismiss}
      >
        {t("app.schemaSkew.dismiss")}
      </button>
    </div>
  );
}

/** The empty main pane: no folder yet, or a folder with no thread open. */
export function EmptyWorkspaceCanvas({
  title,
  bodyKey,
  children,
}: {
  /** Defaults to the "open a folder" title. */
  readonly title?: string;
  readonly bodyKey: MessageKey;
  readonly children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <section className="canvas canvas--empty">
      <div className="empty-panel">
        <div className="session-header__eyebrow">{t("app.empty.eyebrow")}</div>
        <h1>{title ?? t("app.empty.openFolder")}</h1>
        <p>{t(bodyKey)}</p>
        {children}
      </div>
    </section>
  );
}

export function CheckoutUnavailableNotice() {
  const { t } = useTranslation();
  return (
    <p className="workbench__unavailable" role="status">
      {t("app.workbench.checkoutUnavailable")}
    </p>
  );
}
