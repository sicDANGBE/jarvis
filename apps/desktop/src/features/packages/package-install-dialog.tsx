import { useEffect, useRef, useState } from "react";
import { localizedText, type PackagePreview } from "../../../contracts/packages";
import { useTranslation } from "../../i18n";
import { trapDialogFocus } from "../../ui/dialog-focus";
import { PackageDetails } from "./package-details";

export interface PackageFolder {
  readonly id: string;
  readonly name: string;
}

/** The user's agreement: nothing of the package has run before this dialog is confirmed. */
export function PackageInstallDialog({
  preview,
  folders,
  pending,
  error,
  onConfirm,
  onCancel,
}: {
  readonly preview: PackagePreview;
  readonly folders: readonly PackageFolder[];
  readonly pending: boolean;
  readonly error: string | undefined;
  readonly onConfirm: (workspaceId: string, everywhere: boolean) => void;
  readonly onCancel: () => void;
}) {
  const { t, locale } = useTranslation();
  const [target, setTarget] = useState("");
  const dialog = useRef<HTMLDivElement | null>(null);
  const { manifest } = preview;
  const name = localizedText(manifest.title, locale);
  const first = folders[0];
  useEffect(() => {
    dialog.current?.querySelector<HTMLElement>("select, button")?.focus();
  }, []);
  return (
    <div className="extension-dialog-backdrop">
      <div
        ref={dialog}
        aria-label={t("packages.confirm.title", { name })}
        aria-modal="true"
        className="extension-dialog package-dialog"
        data-testid="package-install-dialog"
        role="dialog"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !pending) {
            event.preventDefault();
            onCancel();
          }
          if (event.key === "Tab") trapDialogFocus(event, dialog.current);
        }}
      >
        <div className="extension-dialog__title">{t("packages.confirm.title", { name })}</div>
        <p className="extension-dialog__body">{localizedText(manifest.description, locale)}</p>
        <p className="package-dialog__meta">
          {`${manifest.name} ${manifest.version}`}
          {preview.replaces
            ? ` · ${t("packages.confirm.replace", { version: preview.replaces })}`
            : ""}
        </p>
        <p className="package-dialog__meta">{preview.source}</p>
        <PackageDetails manifest={manifest} />
        <p className="package-dialog__warning">{t("packages.confirm.warning")}</p>
        {first ? (
          <label className="package-dialog__scope">
            <span>{t("packages.confirm.scope")}</span>
            <span className="settings-select-control">
              <select value={target} onChange={(event) => setTarget(event.currentTarget.value)}>
                <option value="">{t("packages.everywhere")}</option>
                {folders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {folder.name}
                  </option>
                ))}
              </select>
            </span>
          </label>
        ) : (
          <p className="settings-warning">{t("packages.openFolderFirst")}</p>
        )}
        {error ? (
          <p className="app-config-message app-config-message--error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="extension-dialog__actions">
          <button
            className="button button--secondary"
            disabled={pending}
            type="button"
            onClick={onCancel}
          >
            {t("settings.common.cancel")}
          </button>
          <button
            className="button button--primary"
            disabled={pending || !first}
            type="button"
            onClick={() => {
              if (first) onConfirm(target || first.id, target === "");
            }}
          >
            {t("packages.install")}
          </button>
        </div>
      </div>
    </div>
  );
}
