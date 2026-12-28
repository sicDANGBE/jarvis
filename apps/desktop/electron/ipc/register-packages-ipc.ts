/** IPC of the Packages page (issues #73 and #74). Every input is checked here. */
import type { BrowserWindow } from "electron";

import { desktopIpc } from "../../contracts/ipc";
import type { MainFrameHandler } from "./main-frame-ipc";
import type { PackagePreview, PackageSource, PackagesState } from "../../contracts/packages";

export interface PackageCapabilities {
  state(): Promise<PackagesState>;
  prepare(source: PackageSource): Promise<PackagePreview>;
  choose(window: BrowserWindow, kind: "folder" | "archive"): Promise<PackagePreview | null>;
  install(token: string, workspaceId: string, everywhere: boolean): Promise<PackagesState>;
  /** A package the agency offers: the agency vouches for it, so any user may install it. */
  installSuggested(id: string): Promise<PackagesState>;
  removeSuggested(id: string): Promise<PackagesState>;
  /** The agency's MCP catalogue (issue #34): vouched for by the agency, so open to any user. */
  installMcpServer(id: string, secrets: Readonly<Record<string, string>>): Promise<PackagesState>;
  removeMcpServer(id: string): Promise<PackagesState>;
  discard(token: string): Promise<void>;
  remove(path: string): Promise<PackagesState>;
  setActive(
    path: string,
    target: { readonly workspaceId: string; readonly everywhere: boolean },
    active: boolean,
  ): Promise<PackagesState>;
}

const text = (value: unknown, name: string): string => {
  if (typeof value !== "string" || !value || value.length > 4096) {
    throw new TypeError(`${name} must be a non-empty string`);
  }
  return value;
};

function packageSource(value: unknown): PackageSource {
  const source = value as { kind?: unknown; path?: unknown; url?: unknown } | null;
  if (source?.kind === "git") return { kind: "git", url: text(source.url, "url") };
  if (source?.kind === "folder" || source?.kind === "archive") {
    return { kind: source.kind, path: text(source.path, "path") };
  }
  throw new TypeError("Unsupported package source");
}

interface ActivationInput {
  readonly path: string;
  readonly target: { readonly workspaceId: string; readonly everywhere: boolean };
  readonly active: boolean;
}

export function registerPackagesIpc(
  packages: PackageCapabilities,
  handle: MainFrameHandler,
  requireAdmin: () => void,
): void {
  /** Installing runs code later, so every change is for administrators (issue #32). */
  const admin = <T>(parse: (raw: unknown) => T) => {
    return (raw: unknown): T => {
      requireAdmin();
      return parse(raw);
    };
  };
  handle(
    desktopIpc.getPackages,
    () => undefined,
    () => packages.state(),
  );
  handle(desktopIpc.preparePackage, admin(packageSource), (source) => packages.prepare(source));
  handle(
    desktopIpc.choosePackage,
    admin((kind) => {
      if (kind === "folder" || kind === "archive") return kind;
      throw new TypeError("Unsupported package kind");
    }),
    (kind, { window }) => packages.choose(window, kind),
  );
  handle(
    desktopIpc.installPackage,
    admin((raw) => {
      const input = raw as { token?: unknown; workspaceId?: unknown; everywhere?: unknown } | null;
      return {
        token: text(input?.token, "token"),
        workspaceId: text(input?.workspaceId, "workspaceId"),
        everywhere: input?.everywhere === true,
      };
    }),
    ({ token, workspaceId, everywhere }) => packages.install(token, workspaceId, everywhere),
  );
  handle(
    desktopIpc.installSuggestedPackage,
    (id) => text(id, "id"),
    (id) => packages.installSuggested(id),
  );
  handle(
    desktopIpc.removeSuggestedPackage,
    (id) => text(id, "id"),
    (id) => packages.removeSuggested(id),
  );
  handle(
    desktopIpc.removeCatalogMcpServer,
    (id) => text(id, "id"),
    (id) => packages.removeMcpServer(id),
  );
  handle(
    desktopIpc.installCatalogMcpServer,
    (raw) => {
      const input = raw as { id?: unknown; secrets?: unknown } | null;
      const secrets: Record<string, string> = {};
      const given = input?.secrets;
      if (given !== undefined) {
        if (typeof given !== "object" || given === null || Array.isArray(given)) {
          throw new TypeError("secrets must be an object");
        }
        const entries = Object.entries(given);
        if (entries.length > 10) throw new TypeError("Too many secrets");
        for (const [name, value] of entries) {
          if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name)) throw new TypeError("Invalid secret name");
          if (typeof value !== "string" || value.length > 8192) {
            throw new TypeError("Invalid secret value");
          }
          secrets[name] = value;
        }
      }
      return { id: text(input?.id, "id"), secrets };
    },
    ({ id, secrets }) => packages.installMcpServer(id, secrets),
  );
  handle(
    desktopIpc.discardPackage,
    (token) => text(token, "token"),
    (token) => packages.discard(token),
  );
  handle(
    desktopIpc.removePackage,
    admin((path) => text(path, "path")),
    (path) => packages.remove(path),
  );
  handle(
    desktopIpc.setPackageActive,
    admin((raw): ActivationInput => {
      const input = raw as {
        path?: unknown;
        target?: { workspaceId?: unknown; everywhere?: unknown };
        active?: unknown;
      } | null;
      return {
        path: text(input?.path, "path"),
        target: {
          workspaceId: text(input?.target?.workspaceId, "workspaceId"),
          everywhere: input?.target?.everywhere === true,
        },
        active: input?.active === true,
      };
    }),
    ({ path, target, active }) => packages.setActive(path, target, active),
  );
}
