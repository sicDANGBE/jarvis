import type { LocalizedText, PackageSource } from "./packages";

/**
 * Tools validated by the agency (issue #33, decision D13): `allowed` lists tool names, or
 * prefixes ending with `*` ("office_*"). Absent: every tool stays available.
 */
export function toolAllowed(name: string, allowed: readonly string[] | undefined): boolean {
  if (!allowed) return true;
  return allowed.some((pattern) =>
    pattern.endsWith("*") ? name.startsWith(pattern.slice(0, -1)) : name === pattern,
  );
}

/** A package of tools the agency offers; installed in one click from the Packages page. */
export interface SuggestedTool {
  /** The package's name (package.json), checked at installation. */
  readonly id: string;
  readonly label: LocalizedText;
  readonly description?: LocalizedText;
  readonly source: PackageSource;
}

/** A suggestion as the Packages page shows it. */
export interface SuggestedToolView {
  readonly id: string;
  readonly label: LocalizedText;
  readonly description?: LocalizedText;
  readonly installedVersion?: string;
}

export interface ToolsConfig {
  readonly allowed?: readonly string[];
  readonly suggested: readonly SuggestedTool[];
}
