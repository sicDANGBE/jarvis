import { useCallback, useEffect, useState, type FormEvent } from "react";
import { builtinPackageIds, type BuiltinPackageId } from "../../../contracts/features";
import type { McpCatalogView } from "../../../contracts/mcp-catalog";
import {
  localizedText,
  packageCategories,
  type InstalledPackage,
  type PackageCategory,
  type PackageManifest,
  type PackagePreview,
  type PackagesState,
} from "../../../contracts/packages";
import { packageOffered, useAppFeatures } from "../../app/app-features";
import { useTranslation, type MessageKey } from "../../i18n";
import { useAuthState } from "../auth/auth-gate";
import { SearchIcon } from "../../ui/icons";
import { SettingsSelect, SettingsSwitch } from "../settings/settings-controls";
import { SettingsGroup, SettingsRow } from "../settings/settings-utils";
import { PackageDetails } from "./package-details";
import { PackageInstallDialog, type PackageFolder } from "./package-install-dialog";

const BUILTIN_CATEGORY: Readonly<Record<BuiltinPackageId, PackageCategory>> = {
  terminal: "code",
  review: "code",
  worktrees: "code",
  ssh: "code",
  browser: "other",
  drawio: "documents",
  documents: "documents",
  mail: "other",
};

/** Electron wraps what the main process throws; the user only needs the message. */
export function ipcMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, "");
}

/** Settings > Packages (issue #74): the one place to see, add and turn on what Jarvis can do. */
export function PackagesPage({ folders }: { readonly folders: readonly PackageFolder[] }) {
  const { t, locale } = useTranslation();
  const features = useAppFeatures();
  // An ordinary user sees only the tools the agency offers (issue #33).
  const isAdmin = useAuthState()?.user?.isAdmin === true;
  const { disabledPackages } = features;
  const [state, setState] = useState<PackagesState | undefined>();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<PackageCategory | "all">("all");
  const [preview, setPreview] = useState<PackagePreview | undefined>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [gitUrl, setGitUrl] = useState("");

  const run = useCallback(async (action: () => Promise<unknown>) => {
    setError(undefined);
    setPending(true);
    try {
      await action();
    } catch (reason) {
      setError(ipcMessage(reason));
    } finally {
      setPending(false);
    }
  }, []);
  const act = (action: () => Promise<unknown>) => void run(action).catch(() => undefined);
  useEffect(() => {
    let active = true;
    window.piApp
      ?.getPackages()
      .then((next) => {
        if (active) setState(next);
      })
      .catch((reason: unknown) => {
        if (active) setError(ipcMessage(reason));
      });
    return () => {
      active = false;
    };
  }, []);

  const api = window.piApp;
  if (!api) return null;
  const words = query.trim().toLowerCase();
  const matches = (text: string, of: PackageCategory) =>
    (category === "all" || category === of) && text.toLowerCase().includes(words);
  const manifestText = (manifest: PackageManifest) =>
    [
      manifest.name,
      localizedText(manifest.title, locale),
      localizedText(manifest.description, locale),
    ].join(" ");

  const builtins = builtinPackageIds.filter(
    (id) =>
      packageOffered(id, features) &&
      matches(
        `${t(`packages.builtin.${id}`)} ${t(`packages.builtin.${id}.sub`)}`,
        BUILTIN_CATEGORY[id],
      ),
  );
  const installed = (state?.installed ?? []).filter((entry) =>
    entry.manifest
      ? matches(manifestText(entry.manifest), entry.manifest.category)
      : matches(entry.path, "other"),
  );
  const available = (state?.available ?? []).filter(
    (entry) =>
      entry.installedVersion !== entry.manifest.version &&
      matches(manifestText(entry.manifest), entry.manifest.category),
  );
  const suggested = (state?.suggested ?? []).filter((entry) =>
    `${entry.id} ${localizedText(entry.label, locale)}`.toLowerCase().includes(words),
  );
  const mcpCatalog = (state?.mcpCatalog ?? []).filter((entry) =>
    `${entry.id} ${localizedText(entry.label, locale)}`.toLowerCase().includes(words),
  );
  const filtering = words.length > 0 || category !== "all";

  const readGit = (event: FormEvent) => {
    event.preventDefault();
    if (!gitUrl.trim()) return;
    act(async () => {
      setPreview(await api.preparePackage({ kind: "git", url: gitUrl.trim() }));
      setGitUrl("");
    });
  };
  const choose = (kind: "folder" | "archive") =>
    act(async () => setPreview((await api.choosePackage(kind)) ?? undefined));

  return (
    <>
      <div className="resource-toolbar">
        <SettingsSelect
          label={t("packages.category")}
          options={[
            { value: "all", label: t("packages.category.all") },
            ...packageCategories.map((value) => ({
              value,
              label: t(`packages.category.${value}`),
            })),
          ]}
          value={category}
          onChange={setCategory}
        />
        <label className="resource-search">
          <SearchIcon />
          <input
            aria-label={t("packages.search")}
            placeholder={t("packages.search")}
            spellCheck={false}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </label>
      </div>

      {error && !preview ? (
        <p className="app-config-message app-config-message--error packages-error" role="alert">
          {error}
        </p>
      ) : null}

      {suggested.length > 0 ? (
        <SettingsGroup
          title={t("packages.suggested")}
          description={t("packages.suggested.description")}
        >
          {suggested.map((entry) => (
            <SettingsRow
              key={entry.id}
              title={localizedText(entry.label, locale)}
              description={entry.description ? localizedText(entry.description, locale) : entry.id}
            >
              {entry.installedVersion ? (
                <>
                  <span className="tool-state" data-state="available">
                    {t("packages.suggested.installed", { version: entry.installedVersion })}
                  </span>
                  <button
                    className="button button--secondary"
                    data-testid="remove-suggested"
                    disabled={pending}
                    type="button"
                    onClick={() =>
                      act(async () => setState(await api.removeSuggestedPackage(entry.id)))
                    }
                  >
                    {t("packages.remove")}
                  </button>
                </>
              ) : (
                <button
                  className="button button--primary"
                  data-testid="install-suggested"
                  disabled={pending}
                  type="button"
                  onClick={() =>
                    act(async () => setState(await api.installSuggestedPackage(entry.id)))
                  }
                >
                  {t(pending ? "packages.suggested.installing" : "packages.install")}
                </button>
              )}
            </SettingsRow>
          ))}
        </SettingsGroup>
      ) : null}

      {mcpCatalog.length > 0 ? (
        <SettingsGroup
          title={t("packages.mcpCatalog")}
          description={t("packages.mcpCatalog.description")}
        >
          {mcpCatalog.map((entry) => (
            <McpCatalogRow
              key={entry.id}
              entry={entry}
              pending={pending}
              onInstall={(secrets) =>
                act(async () => setState(await api.installCatalogMcpServer(entry.id, secrets)))
              }
              onRemove={() => act(async () => setState(await api.removeCatalogMcpServer(entry.id)))}
            />
          ))}
        </SettingsGroup>
      ) : null}

      {isAdmin ? (
        <>
          {builtins.length > 0 ? (
            <SettingsGroup
              title={t("packages.builtin")}
              description={t("packages.builtin.description")}
            >
              {builtins.map((id) => (
                <SettingsRow
                  key={id}
                  title={t(`packages.builtin.${id}`)}
                  description={t(`packages.builtin.${id}.sub`)}
                >
                  <SettingsSwitch
                    checked={!disabledPackages.includes(id)}
                    disabled={pending}
                    label={t(`packages.builtin.${id}`)}
                    onChange={(enabled) => act(() => api.setBuiltinPackageEnabled(id, enabled))}
                  />
                </SettingsRow>
              ))}
            </SettingsGroup>
          ) : null}

          <SettingsGroup title={t("packages.installed")}>
            {installed.length === 0 ? (
              <SettingsRow title={t(filtering ? "packages.noMatch" : "packages.installed.none")} />
            ) : (
              installed.map((entry) => (
                <InstalledRow
                  key={entry.id}
                  entry={entry}
                  folders={folders}
                  pending={pending}
                  onRemove={() => act(async () => setState(await api.removePackage(entry.path)))}
                  onSetActive={(target, active) =>
                    act(async () =>
                      setState(await api.setPackageActive(entry.path, target, active)),
                    )
                  }
                />
              ))
            )}
          </SettingsGroup>

          <SettingsGroup title={t("packages.available")}>
            {available.length === 0 ? (
              <SettingsRow title={t(filtering ? "packages.noMatch" : "packages.available.none")} />
            ) : (
              available.map((entry) => (
                <SettingsRow
                  key={entry.path}
                  title={localizedText(entry.manifest.title, locale)}
                  description={localizedText(entry.manifest.description, locale)}
                >
                  <button
                    className="button button--secondary"
                    disabled={pending}
                    type="button"
                    onClick={() =>
                      act(async () =>
                        setPreview(await api.preparePackage({ kind: "folder", path: entry.path })),
                      )
                    }
                  >
                    {entry.installedVersion
                      ? t("packages.update", { version: entry.manifest.version })
                      : t("packages.install")}
                  </button>
                </SettingsRow>
              ))
            )}
          </SettingsGroup>
          {state?.catalogErrors.map((entry) => (
            <p className="settings-warning" key={entry.catalog}>
              {t("packages.catalogError", { catalog: entry.catalog, message: entry.message })}
            </p>
          ))}

          <SettingsGroup title={t("packages.add")} description={t("packages.add.description")}>
            <div className="settings-row package-sources">
              <button
                className="button button--secondary"
                disabled={pending}
                type="button"
                onClick={() => choose("folder")}
              >
                {t("packages.add.folder")}
              </button>
              <button
                className="button button--secondary"
                disabled={pending}
                type="button"
                onClick={() => choose("archive")}
              >
                {t("packages.add.archive")}
              </button>
            </div>
            <form className="settings-row network-host-form" onSubmit={readGit}>
              <input
                aria-label={t("packages.add.git")}
                className="settings-search"
                placeholder={t("packages.add.git")}
                spellCheck={false}
                value={gitUrl}
                onChange={(event) => setGitUrl(event.currentTarget.value)}
              />
              <button
                className="button button--secondary"
                disabled={pending || !gitUrl.trim()}
                type="submit"
              >
                {t(pending ? "packages.add.reading" : "packages.add.read")}
              </button>
            </form>
          </SettingsGroup>

          {preview ? (
            <PackageInstallDialog
              error={error}
              folders={folders}
              pending={pending}
              preview={preview}
              onCancel={() => {
                setPreview(undefined);
                setError(undefined);
                void api.discardPackage(preview.token).catch(() => undefined);
              }}
              onConfirm={(workspaceId, everywhere) =>
                act(async () => {
                  setState(await api.installPackage(preview.token, workspaceId, everywhere));
                  setPreview(undefined);
                })
              }
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}

/** A server of the agency's catalogue: missing credentials are typed here, then kept in the vault. */
function McpCatalogRow({
  entry,
  pending,
  onInstall,
  onRemove,
}: {
  readonly entry: McpCatalogView;
  readonly pending: boolean;
  readonly onInstall: (secrets: Readonly<Record<string, string>>) => void;
  readonly onRemove: () => void;
}) {
  const { t, locale } = useTranslation();
  const [values, setValues] = useState<Record<string, string>>({});
  const missing = entry.secrets.filter((secret) => !secret.stored);
  const ready = missing.every((secret) => values[secret.name]?.trim());
  return (
    <div className="package-row" data-testid="mcp-catalog-server">
      <SettingsRow
        title={localizedText(entry.label, locale)}
        description={entry.description ? localizedText(entry.description, locale) : entry.id}
      >
        {entry.installed ? (
          <>
            <span className="tool-state" data-state="available">
              {t("packages.mcpCatalog.installed")}
            </span>
            <button
              className="button button--secondary"
              disabled={pending}
              type="button"
              onClick={onRemove}
            >
              {t("packages.remove")}
            </button>
          </>
        ) : (
          <button
            className="button button--primary"
            data-testid="install-mcp-server"
            disabled={pending || !ready}
            type="button"
            onClick={() => {
              onInstall(values);
              setValues({});
            }}
          >
            {t("packages.install")}
          </button>
        )}
      </SettingsRow>
      {!entry.installed
        ? missing.map((secret) => (
            <label className="settings-row mcp-catalog-secret" key={secret.name}>
              <span>
                {t("packages.mcpCatalog.secret", { label: localizedText(secret.label, locale) })}
              </span>
              <input
                aria-label={localizedText(secret.label, locale)}
                autoComplete="off"
                className="settings-search"
                spellCheck={false}
                type="password"
                value={values[secret.name] ?? ""}
                onChange={(event) =>
                  setValues((current) => ({ ...current, [secret.name]: event.currentTarget.value }))
                }
              />
            </label>
          ))
        : null}
    </div>
  );
}

function InstalledRow({
  entry,
  folders,
  pending,
  onSetActive,
  onRemove,
}: {
  readonly entry: InstalledPackage;
  readonly folders: readonly PackageFolder[];
  readonly pending: boolean;
  readonly onSetActive: (
    target: { readonly workspaceId: string; readonly everywhere: boolean },
    active: boolean,
  ) => void;
  readonly onRemove: () => void;
}) {
  const { t, locale } = useTranslation();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { manifest } = entry;
  const name = manifest ? localizedText(manifest.title, locale) : entry.path;
  const activeFolders = folders.filter((folder) => entry.workspaceIds.includes(folder.id));
  const status = entry.everywhere
    ? t("packages.on.everywhere")
    : activeFolders.length > 0
      ? t("packages.on.in", { folders: activeFolders.map((folder) => folder.name).join(", ") })
      : t("packages.off");
  const first = folders[0];
  const everywhereLabel = `${name} : ${t("packages.everywhere")}`;
  return (
    <div className="package-row" data-testid="installed-package">
      <SettingsRow title={name} description={entry.error ?? status}>
        <button
          aria-expanded={open}
          className="button button--secondary"
          type="button"
          onClick={() => setOpen((value) => !value)}
        >
          {t("packages.details")}
        </button>
      </SettingsRow>
      {open ? (
        <div className="package-row__details">
          {manifest ? <p>{localizedText(manifest.description, locale)}</p> : null}
          {manifest ? <PackageDetails manifest={manifest} /> : null}
          <h4>{t("packages.activeIn")}</h4>
          <ul className="package-row__folders">
            <li>
              <span>{t("packages.everywhere")}</span>
              <SettingsSwitch
                checked={entry.everywhere}
                disabled={pending || !first}
                label={everywhereLabel}
                onChange={(active) => {
                  if (first) onSetActive({ workspaceId: first.id, everywhere: true }, active);
                }}
              />
            </li>
            {folders.map((folder) => (
              <li key={folder.id}>
                <span>{folder.name}</span>
                <SettingsSwitch
                  checked={entry.everywhere || entry.workspaceIds.includes(folder.id)}
                  disabled={pending || entry.everywhere}
                  label={`${name} : ${folder.name}`}
                  onChange={(active) =>
                    onSetActive({ workspaceId: folder.id, everywhere: false }, active)
                  }
                />
              </li>
            ))}
          </ul>
          <p className="package-dialog__meta">
            {manifest ? `${manifest.name} ${manifest.version} · ` : ""}
            {t("packages.source")}
            {" : "}
            {entry.source}
          </p>
          <div className="package-row__actions">
            {confirming ? (
              <>
                <span>{t("packages.remove.confirm", { name })}</span>
                <button
                  className="button button--secondary"
                  type="button"
                  onClick={() => setConfirming(false)}
                >
                  {t("settings.common.cancel")}
                </button>
              </>
            ) : null}
            <button
              className="button button--secondary"
              disabled={pending}
              type="button"
              onClick={() => (confirming ? onRemove() : setConfirming(true))}
            >
              {t("packages.remove")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const DISMISSED_KEY = "jarvis.packages-hint-dismissed";

/** New thread, first installation: the core is enough, and the rest is one click away (#75). */
export function PackagesHint({ onOpen }: { readonly onOpen: () => void }) {
  const { t } = useTranslation();
  const { disabledPackages } = useAppFeatures();
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED_KEY) === "1");
  if (dismissed || disabledPackages.length < builtinPackageIds.length) return null;
  const dismiss = () => {
    localStorage.setItem(DISMISSED_KEY, "1");
    setDismissed(true);
  };
  return (
    <section className="network-choice" data-testid="packages-hint">
      <p className="network-choice__body">{t("packages.firstLaunch")}</p>
      <div className="network-choice__actions">
        <button
          className="button button--secondary"
          type="button"
          onClick={() => {
            dismiss();
            onOpen();
          }}
        >
          {t("packages.firstLaunch.action")}
        </button>
        <button className="button button--secondary" type="button" onClick={dismiss}>
          {t("packages.firstLaunch.dismiss")}
        </button>
      </div>
    </section>
  );
}
