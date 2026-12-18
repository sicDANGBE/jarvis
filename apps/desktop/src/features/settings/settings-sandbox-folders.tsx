import { useState } from "react";
import { useTranslation } from "../../i18n";
import { SettingsSwitch } from "./settings-controls";
import { SettingsGroup, SettingsRow } from "./settings-utils";
import { stringList, useManagedSettings } from "./use-managed-settings";

const READ = "sandbox.readPaths";
const WRITE = "sandbox.writePaths";
const HOST = "sandbox.hostCommands";

/** Settings › Application: the folders the agent's sandboxed commands reach besides the thread's. */
export function SettingsSandboxFolders() {
  const { t } = useTranslation();
  const { find, change } = useManagedSettings();
  const [error, setError] = useState<string | undefined>();
  const read = stringList(find(READ));
  const write = stringList(find(WRITE));
  const locked = find(READ)?.locked === true || find(WRITE)?.locked === true;
  const folders = [...new Set([...read, ...write])].sort((a, b) => a.localeCompare(b));

  const run = (work: () => Promise<void>) => {
    setError(undefined);
    work().catch((reason: unknown) =>
      setError(
        (reason instanceof Error ? reason.message : String(reason)).replace(
          /^Error invoking remote method '[^']+': (Error: )?/,
          "",
        ),
      ),
    );
  };
  /** Closed first, then opened: a failure in between never leaves more access than asked. */
  const place = async (path: string, access: "read" | "write" | undefined) => {
    if (write.includes(path) && access !== "write")
      await change(
        WRITE,
        write.filter((entry) => entry !== path),
      );
    if (read.includes(path) && access !== "read")
      await change(
        READ,
        read.filter((entry) => entry !== path),
      );
    if (access === "write" && !write.includes(path)) await change(WRITE, [...write, path]);
    if (access === "read" && !read.includes(path)) await change(READ, [...read, path]);
  };
  const add = async () => {
    const path = await window.piApp?.chooseSandboxFolder();
    if (path && !folders.includes(path)) await place(path, "read");
  };

  return (
    <div data-testid="sandbox-folders">
      <SettingsGroup
        title={t("sandboxFolders.title")}
        description={t("sandboxFolders.description")}
      >
        {folders.length === 0 ? <SettingsRow title={t("sandboxFolders.empty")} /> : null}
        {folders.map((path) => (
          <SettingsRow key={path} title={path}>
            <div className="settings-row__actions">
              <span className="settings-select-control">
                <select
                  aria-label={t("sandboxFolders.access", { path })}
                  disabled={locked}
                  value={write.includes(path) ? "write" : "read"}
                  onChange={(event) => {
                    const access = event.currentTarget.value === "write" ? "write" : "read";
                    run(() => place(path, access));
                  }}
                >
                  <option value="read">{t("sandboxFolders.read")}</option>
                  <option value="write">{t("sandboxFolders.write")}</option>
                </select>
              </span>
              <button
                className="button button--secondary"
                disabled={locked}
                type="button"
                aria-label={t("sandboxFolders.remove", { path })}
                onClick={() => run(() => place(path, undefined))}
              >
                {t("ui.remove")}
              </button>
            </div>
          </SettingsRow>
        ))}
        {/* Commands on the computer itself, approved one by one (issue #79). */}
        <SettingsRow
          title={t("sandboxFolders.hostCommands")}
          description={t("sandboxFolders.hostCommandsDescription")}
        >
          <SettingsSwitch
            label={t("sandboxFolders.hostCommands")}
            checked={find(HOST)?.value === true}
            disabled={find(HOST)?.locked === true}
            onChange={(value) => run(() => change(HOST, value))}
          />
        </SettingsRow>
        <SettingsRow title="">
          <button
            className="button button--secondary"
            disabled={locked}
            type="button"
            onClick={() => run(add)}
          >
            {t("sandboxFolders.add")}
          </button>
        </SettingsRow>
      </SettingsGroup>
      {error ? (
        <p className="app-config-message app-config-message--error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
