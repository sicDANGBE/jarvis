/** Relie les paquets installés (package-store) aux réglages de Pi et à la page Paquets. */
import { dialog, type BrowserWindow } from "electron";

import type { DesktopAppState } from "../../contracts/desktop-state";
import type { PackagesState } from "../../contracts/packages";
import type { SuggestedTool, SuggestedToolView } from "../../contracts/tool-policy";
import type { PackageCapabilities } from "../ipc/register-packages-ipc";
import type { McpCatalog } from "./mcp-catalog";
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
  /** Tool packages the agency offers (issue #33). */
  readonly suggested: () => readonly SuggestedTool[];
  /** The agency's MCP catalogue (issue #34); absent: empty. */
  readonly mcpCatalog?: McpCatalog;
}

export function createPackageCapabilities(host: PackageHost): PackageCapabilities {
  const state = async (): Promise<PackagesState> => {
    const [installed, catalogs] = await Promise.all([
      host.store.installed(host.workspaces()),
      host.store.available(),
    ]);
    const suggested = host.suggested().map(({ id, label, description }): SuggestedToolView => {
      const installedVersion = host.store.installedVersion(id);
      return {
        id,
        label,
        ...(description === undefined ? {} : { description }),
        ...(installedVersion === undefined ? {} : { installedVersion }),
      };
    });
    const mcpCatalog = host.mcpCatalog ? await host.mcpCatalog.list() : [];
    return { installed, ...catalogs, suggested, mcpCatalog };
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
    installSuggested: async (id) => {
      const suggestion = host.suggested().find((entry) => entry.id === id);
      if (!suggestion) throw new PackageError("L'agence ne propose pas ce paquet.");
      const first = host.workspaces()[0];
      if (!first) throw new PackageError("Ouvrez d'abord un dossier de travail.");
      const preview = await host.store.prepare(suggestion.source);
      if (preview.manifest.name !== id) {
        await host.store.discard(preview.token);
        throw new PackageError(
          `Le paquet reçu s'appelle « ${preview.manifest.name} », l'agence proposait « ${id} ».`,
        );
      }
      const path = await host.store.commit(preview.token);
      await setActive(first.id, path, "user", true);
      return state();
    },
    removeSuggested: async (id) => {
      if (!host.suggested().some((entry) => entry.id === id)) {
        throw new PackageError("L'agence ne propose pas ce paquet.");
      }
      const entry = (await host.store.installed(host.workspaces())).find(
        (item) => item.manifest?.name === id && host.store.owns(item.path),
      );
      if (!entry) throw new PackageError("Ce paquet n'est pas installé.");
      await turnOffEverywhere(entry.path);
      await host.store.remove(entry.path);
      return state();
    },
    installMcpServer: async (id, secrets) => {
      if (!host.mcpCatalog) throw new PackageError("L'agence ne propose pas ce serveur.");
      await host.mcpCatalog.install(id, secrets);
      return state();
    },
    removeMcpServer: async (id) => {
      if (!host.mcpCatalog) throw new PackageError("L'agence ne propose pas ce serveur.");
      await host.mcpCatalog.remove(id);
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
