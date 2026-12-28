/** The local configuration file as the Settings › Application page sees it (issue #43). */
export interface AppConfigState {
  /** Development build with an administrator: the file can be edited from the app. */
  readonly editable: boolean;
  readonly path: string;
  /** The file's text, or a starter document when it does not exist yet. */
  readonly text: string;
  readonly exists: boolean;
  /** The configuration in effect since startup: loaded, absent, invalid or ignored (production). */
  readonly status: "loaded" | "absent" | "invalid" | "production";
  readonly error?: string;
  /** Saved since startup: some changes apply only after a restart. */
  readonly restartRequired: boolean;
  /** The agency's initialization server, when jarvis-config.json declares one (issue #100). */
  readonly server?: InitServerView;
}

/** The initialization call as Settings › Application shows it (issue #100). */
export interface InitServerView {
  /**
   * ok: answered since startup; pending: not asked yet; stale: unreachable, valid configuration
   * kept; restricted: no valid configuration, intranet only; denied: 403; invalid: `server` block.
   */
  readonly status: "ok" | "pending" | "stale" | "restricted" | "denied" | "invalid";
  readonly url?: string;
  readonly issuedAt?: string;
  readonly expiresAt?: string;
  readonly lastSuccessAt?: string;
  readonly error?: string;
}

export type AppConfigCheck =
  | { readonly ok: true; readonly warnings: readonly string[] }
  | { readonly ok: false; readonly error: string };

/**
 * Features the agency's configuration turns on (issue #4). Without developer mode, Jarvis shows
 * neither the terminal, the git review, worktrees nor extensions; the Files tool stays.
 */
export interface AppFeatures {
  readonly developerMode: boolean;
  /** Tools validated by the agency (issue #33); absent: every tool is available. */
  readonly toolsAllowed?: readonly string[];
  /** The agency offers tool packages or MCP servers: the Packages page opens to every user. */
  readonly toolsSuggested?: boolean;
}

/** A desktop program the agent can drive, as found on this computer (issue #43). */
export interface DesktopToolStatus {
  readonly id: "browser" | "drawio" | "keyring" | "office" | "git";
  readonly state: "available" | "missing";
  /** The program found, for example "firefox". */
  readonly program?: string;
}

export type SandboxMode = "off" | "preferred" | "required";

/** The command sandbox's state, for Settings (issue #55). */
export interface SandboxStatus {
  readonly mode: SandboxMode;
  /** landlock : couche standard ; no-network : noyau sans filtrage réseau ; unavailable ; off. */
  readonly layer: "landlock" | "no-network" | "unavailable" | "off";
  readonly landlockAbi: number;
}
