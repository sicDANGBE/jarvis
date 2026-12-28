/*
 * Jarvis packages (decision D22): Pi packages (`pi` key of package.json: extensions, skills,
 * prompts, themes) with an optional `jarvis` key saying, in plain words, what the package adds and
 * what it reaches. Shared by main and renderer.
 */

/** A text in the interface's languages; French is the reference. */
import type { McpCatalogView } from "./mcp-catalog";
import type { SuggestedToolView } from "./tool-policy";

export type LocalizedText = string | { readonly fr: string; readonly en?: string };

export const packageCategories = ["code", "documents", "data", "tracking", "other"] as const;
export type PackageCategory = (typeof packageCategories)[number];

/** What a package says it reaches. It informs the user; it is not a sandbox. */
export interface PackageAccess {
  readonly files: "none" | "read" | "write";
  readonly network: readonly string[];
  readonly programs: readonly string[];
  readonly secrets: readonly string[];
}

export interface PackageManifest {
  /** npm name, the package's identity. */
  readonly name: string;
  readonly version: string;
  readonly title: LocalizedText;
  readonly description: LocalizedText;
  readonly category: PackageCategory;
  /** Absent when the package has no `jarvis.access`: "accesses not declared". */
  readonly access?: PackageAccess;
  readonly adds: {
    readonly extensions: readonly string[];
    readonly skills: readonly string[];
    readonly prompts: readonly string[];
    readonly themes: readonly string[];
    /** Assistants (A3, issue #94), from the folder `jarvis.assistants` names. */
    readonly assistants: readonly string[];
  };
}

export interface InstalledPackage {
  readonly id: string;
  readonly manifest?: PackageManifest;
  /** Why the package cannot load, when its folder no longer reads. */
  readonly error?: string;
  readonly path: string;
  /** Where it came from: a folder, an archive or a Git address. */
  readonly source: string;
  /** Jarvis holds its files (installed from here), or only a reference (added in Pi's settings). */
  readonly managed: boolean;
  readonly everywhere: boolean;
  /** Folders (workspace ids) where it is on. */
  readonly workspaceIds: readonly string[];
}

export interface AvailablePackage {
  readonly catalog: string;
  readonly path: string;
  readonly manifest: PackageManifest;
  /** The installed version, when it is already there. */
  readonly installedVersion?: string;
}

export interface PackagesState {
  readonly installed: readonly InstalledPackage[];
  readonly available: readonly AvailablePackage[];
  /** Catalogues that could not be read, with the reason. */
  readonly catalogErrors: readonly { readonly catalog: string; readonly message: string }[];
  /** Tool packages the agency offers (issue #33), installed in one click. */
  readonly suggested: readonly SuggestedToolView[];
  /** The agency's MCP server catalogue (issue #34), installed in one click. */
  readonly mcpCatalog: readonly McpCatalogView[];
}

/** A package read and waiting for the user's agreement. Nothing of it has run. */
export interface PackagePreview {
  readonly token: string;
  readonly source: string;
  readonly manifest: PackageManifest;
  /** The version it replaces. */
  readonly replaces?: string;
}

export type PackageSource =
  | { readonly kind: "folder"; readonly path: string }
  | { readonly kind: "archive"; readonly path: string }
  | { readonly kind: "git"; readonly url: string };

export function localizedText(text: LocalizedText, locale: string): string {
  if (typeof text === "string") return text;
  return locale === "en" ? (text.en ?? text.fr) : text.fr;
}
