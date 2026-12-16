/** Relie les paquets installés (package-store) aux réglages de Pi et à la page Paquets. */
import { dialog, type BrowserWindow } from "electron";

import type { DesktopAppState } from "../../contracts/desktop-state";
import type { PackagesState } from "../../contracts/packages";
import type { PackageCapabilities } from "../ipc/register-packages-ipc";
import { PackageError } from "./package-manifest";
import type { PackageStore } from "./package-store";

interface PackageHost {
  readonly store: PackageStore;
  readonly workspaces: () => readonly { readonly id: string; readonly path: string }[];
  readonly setActive: (
    workspaceId: string,
    path: string,
    scope: "user" | "project",
    active: boolean,
  ) => Promise<DesktopAppState>;
  readonly chooseTitle: (kind: "folder" | "archive") => string;
}

export function createPackageCapabilities(host: PackageHost): PackageCapabilities {
  const state = async (): Promise<PackagesState> => {
    const [installed, catalogs] = await Promise.all([
      host.store.installed(host.workspaces()),
      host.store.available(),
    ]);
    return { installed, ...catalogs };
  };
  const setActive = async (
    workspaceId: string,
    path: string,
    scope: "user" | "project",
    active: boolean,
  ) => {
    const next = await host.setActive(workspaceId, path, scope, active);
    if (next.lastError) throw new PackageError(next.lastError);
  };
  const turnOffEverywhere = async (path: string) => {
    const workspaces = host.workspaces();
    const entry = (await host.store.installed(workspaces)).find((item) => item.path === path);
    for (const id of entry?.workspaceIds ?? []) await setActive(id, path, "project", false);
    const first = workspaces[0];
    if (entry?.everywhere && first) await setActive(first.id, path, "user", false);
  };
  return {
    state,
    prepare: (source) => host.store.prepare(source),
    choose: async (window: BrowserWindow, kind) => {
      const result = await dialog.showOpenDialog(window, {
        title: host.chooseTitle(kind),
        properties: [kind === "folder" ? "openDirectory" : "openFile"],
        ...(kind === "archive" ? { filters: [{ name: "tgz", extensions: ["tgz", "gz"] }] } : {}),
      });
      const path = result.canceled ? undefined : result.filePaths[0];
      return path ? host.store.prepare({ kind, path }) : null;
    },
    install: async (token, workspaceId, everywhere) => {
      const path = await host.store.commit(token);
      await setActive(workspaceId, path, everywhere ? "user" : "project", true);
      return state();
    },
    discard: (token) => host.store.discard(token),
    remove: async (path) => {
      await turnOffEverywhere(path);
      await host.store.remove(path);
      return state();
    },
    setActive: async (path, target, active) => {
      const known = (await host.store.installed(host.workspaces())).some((e) => e.path === path);
      if (!known) throw new PackageError("Ce paquet n'est pas installé.");
      await setActive(target.workspaceId, path, target.everywhere ? "user" : "project", active);
      return state();
    },
  };
}
