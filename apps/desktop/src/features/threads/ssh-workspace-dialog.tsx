import { useState, useEffect, useRef, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { sshWorkspaceUri } from "@jarvis/session-driver";
import type { PiDesktopApi } from "../../../contracts/ipc";
import type { SshDirectoryListing } from "../../../contracts/ssh";
import { useTranslation } from "../../i18n";

/** An example absolute path, not copy: it reads the same in every language. */
const REMOTE_PATH_EXAMPLE = "/root/project";

function failureText(failure: unknown): string {
  const text = failure instanceof Error ? failure.message : String(failure);
  return text.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

export function SshWorkspaceDialog({
  onConnect,
  onClose,
  api,
}: {
  readonly onConnect: (uri: string) => Promise<void>;
  readonly onClose: () => void;
  readonly api: Pick<PiDesktopApi, "listSshHosts" | "browseSshDirectory">;
}) {
  const { t } = useTranslation();
  const [host, setHost] = useState("");
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hosts, setHosts] = useState<string[]>([]);
  const [loadingHosts, setLoadingHosts] = useState(true);
  const [browsing, setBrowsing] = useState(false);
  const [listing, setListing] = useState<SshDirectoryListing>();
  const generation = useRef(0);
  useEffect(() => {
    let active = true;
    void api
      .listSshHosts()
      .then((values) => {
        if (active) setHosts(values);
      })
      .catch((failure: unknown) => {
        if (active) setError(failureText(failure));
      })
      .finally(() => {
        if (active) setLoadingHosts(false);
      });
    return () => {
      active = false;
      generation.current++;
    };
  }, [api]);
  const browse = async (selectedHost: string, directory: string) => {
    const request = ++generation.current;
    setBrowsing(true);
    setError("");
    try {
      const result = await api.browseSshDirectory(selectedHost, directory);
      if (request !== generation.current) return;
      setListing(result);
      setPath(result.path);
    } catch (failure) {
      if (request === generation.current) setError(failureText(failure));
    } finally {
      if (request === generation.current) setBrowsing(false);
    }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (!path.trim().startsWith("/")) throw new Error(t("threads.ssh.absolutePathRequired"));
      await onConnect(sshWorkspaceUri(host.trim(), path.trim()));
      onClose();
    } catch (failure) {
      setError(failureText(failure));
    } finally {
      setBusy(false);
    }
  };
  return createPortal(
    <div
      className="ssh-workspace-backdrop"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) onClose();
      }}
    >
      <form
        className="ssh-workspace-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("threads.ssh.connectWorkspace")}
        onSubmit={(event) => {
          void submit(event).catch(console.error);
        }}
      >
        <h2>{t("threads.ssh.title")}</h2>
        <p>{t("threads.ssh.intro")}</p>
        <label>
          {t("threads.ssh.host")}
          <select
            aria-label={t("threads.ssh.host")}
            autoFocus
            required
            value={host}
            onChange={(event) => {
              const next = event.target.value;
              setHost(next);
              setPath("");
              setListing(undefined);
              if (next) void browse(next, "").catch(console.error);
            }}
            disabled={busy || loadingHosts}
          >
            <option value="" disabled>
              {loadingHosts ? t("threads.ssh.readingConfig") : t("threads.ssh.selectHost")}
            </option>
            {hosts.map((alias) => (
              <option key={alias} value={alias}>
                {alias}
              </option>
            ))}
          </select>
        </label>
        {!loadingHosts && hosts.length === 0 ? <p>{t("threads.ssh.noHosts")}</p> : null}
        <label>
          {t("threads.ssh.remoteFolder")}
          <input
            required
            value={path}
            onChange={(event) => setPath(event.target.value)}
            placeholder={REMOTE_PATH_EXAMPLE}
            disabled={busy || !host || browsing}
          />
        </label>
        <div className="ssh-workspace-browser-actions">
          <button
            type="button"
            className="button"
            disabled={!host || busy || browsing}
            onClick={() => {
              void browse(host, path).catch(console.error);
            }}
          >
            {t("threads.ssh.browsePath")}
          </button>
          <button
            type="button"
            className="button"
            disabled={!host || busy || browsing}
            onClick={() => {
              void browse(host, "").catch(console.error);
            }}
          >
            {t("threads.ssh.home")}
          </button>
          <button
            type="button"
            className="button"
            disabled={!listing?.parent || busy || browsing}
            onClick={() => {
              if (listing?.parent) void browse(host, listing.parent).catch(console.error);
            }}
          >
            {t("threads.ssh.up")}
          </button>
        </div>
        {browsing ? <p role="status">{t("threads.ssh.readingFolders")}</p> : null}
        {listing && !browsing ? (
          <div className="ssh-workspace-folders" aria-label={t("threads.ssh.remoteFolders")}>
            <p className="ssh-workspace-current-path">{listing.path}</p>
            {listing.directories.map((name) => (
              <button
                type="button"
                key={name}
                disabled={busy}
                onClick={() => {
                  void browse(host, `${listing.path === "/" ? "" : listing.path}/${name}`).catch(
                    console.error,
                  );
                }}
              >
                {name}
              </button>
            ))}
            {listing.directories.length === 0 ? <p>{t("threads.ssh.noSubfolders")}</p> : null}
            {listing.truncated ? <p>{t("threads.ssh.truncated")}</p> : null}
          </div>
        ) : null}
        <p>{t("threads.ssh.hostNotice")}</p>
        {error ? <p role="alert">{error}</p> : null}
        <div className="ssh-workspace-dialog__actions">
          <button type="button" className="button" disabled={busy} onClick={onClose}>
            {t("threads.common.cancel")}
          </button>
          <button
            type="submit"
            className="button button--primary"
            disabled={busy || browsing || !host || !path.trim()}
          >
            {busy ? t("threads.ssh.connecting") : t("threads.ssh.connect")}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
