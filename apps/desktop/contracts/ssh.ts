export interface SshDirectoryListing {
  readonly path: string;
  readonly home: string;
  readonly parent: string | null;
  readonly directories: readonly string[];
  readonly truncated: boolean;
}

/** One `Key value` line of an OpenSSH configuration block. */
export interface SshConfigOption {
  readonly key: string;
  readonly value: string;
}

/** A Host or Match block of `~/.ssh/config` or a file it includes (Settings › SSH). */
export interface SshHostEntry {
  readonly kind: "host" | "match";
  readonly patterns: readonly string[];
  /** Absolute path of the file that holds the block, and its first line (1-based). */
  readonly file: string;
  readonly line: number;
  readonly options: readonly SshConfigOption[];
  /** A single concrete alias in a file under ~/.ssh: Jarvis can edit or delete it. */
  readonly editable: boolean;
}

/** A key pair in ~/.ssh. Only the public half is ever read. */
export interface SshKeyInfo {
  readonly name: string;
  readonly path: string;
  readonly type: string;
  readonly publicKey: string;
}

export interface SshConfigState {
  readonly configPath: string;
  readonly exists: boolean;
  readonly hosts: readonly SshHostEntry[];
  readonly keys: readonly SshKeyInfo[];
}

/** A host as the settings form sends it; `originalAlias` names the block being edited. */
export interface SshHostInput {
  readonly alias: string;
  readonly originalAlias?: string;
  readonly options: readonly SshConfigOption[];
}

export type SshTestResult =
  | { readonly ok: true; readonly durationMs: number }
  | { readonly ok: false; readonly message: string };
