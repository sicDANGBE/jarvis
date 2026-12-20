/**
 * Bac à sable des commandes (issue #55) : politique et enveloppe pour le lanceur `jarvis-sandbox`
 * (Rust, Landlock + seccomp, sans privilège). L'outil `bash`, les commandes proposées et les
 * serveurs MCP stdio passent par lui.
 *
 * - Lecture seule : le système (`/usr`, `/lib`, `/etc`, `/var`…), quelques outils de
 *   développement sous `$HOME` et `~/.gitconfig`.
 * - Lecture-écriture : le dossier de la discussion, le dossier temporaire (caches des outils).
 * - `$HOME` listable, noms seulement (issue #79).
 * - Aucun contenu lisible ailleurs : `~/.config/Jarvis` (coffre, identifiants, traces, journal),
 *   `~/.ssh`, `~/.gnupg`, trousseaux, profils de navigateur…
 * - Réseau : seulement le proxy de Jarvis (`HTTPS_PROXY`), qui applique la passerelle.
 * - Les variables dont le nom évoque un secret ne sont pas transmises (fait par le lanceur).
 */
import { existsSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import type { SandboxStatus } from "../../contracts/app-config";

export type { SandboxMode } from "../../contracts/app-config";
import type { SandboxMode } from "../../contracts/app-config";

export interface SandboxConfig {
  readonly mode: SandboxMode;
  /** Dossiers supplémentaires en lecture seule (outils internes…). */
  readonly readPaths: readonly string[];
  /** Dossiers supplémentaires en lecture-écriture. */
  readonly writePaths: readonly string[];
}

export interface SandboxPolicy {
  readonly mode: "preferred" | "required";
  readonly read: readonly string[];
  readonly write: readonly string[];
  /** Listing only: names are visible, contents are not (issue #79). */
  readonly list: readonly string[];
  readonly proxyPort?: number;
  readonly env: Readonly<Record<string, string>>;
  /** Variables kept despite a secret-like name (an MCP server's own configuration). */
  readonly keepEnv?: readonly string[];
}

const SYSTEM_READ = [
  "/usr",
  "/lib",
  "/lib32",
  "/lib64",
  "/bin",
  "/sbin",
  "/etc",
  "/opt",
  "/proc",
  "/sys",
  "/run",
  "/dev",
  // Logs, packages and services of the computer, readable as the user can read them (#79).
  "/var",
];
const DEVICES_WRITE = ["/dev/null", "/dev/zero", "/dev/tty", "/dev/pts", "/dev/shm", "/dev/ptmx"];
/** Outils de développement usuels sous `$HOME`, en lecture seule. */
const HOME_TOOLS = [
  ".nvm",
  ".volta",
  ".local/bin",
  ".local/lib",
  ".local/share/pnpm",
  ".cargo/bin",
  ".rustup",
  ".pyenv",
  ".sdkman",
  ".gitconfig",
  ".config/git",
];

/** Dossiers d'identifiants : jamais ouverts à l'agent, ni eux ni un dossier qui les contient. */
const PRIVATE_FOLDERS = [
  ".ssh",
  ".gnupg",
  ".config",
  ".local/share/keyrings",
  ".local/share/kwalletd",
  ".pki",
  ".mozilla",
  ".thunderbird",
  ".password-store",
  ".aws",
  ".azure",
  ".kube",
  ".docker",
  ".pi",
  "snap",
  ".var",
];

/** Vrai si ouvrir `path` à l'agent lui donnerait des identifiants (liens symboliques suivis). */
export function exposesPrivateFolder(
  path: string,
  options: { readonly home?: string; readonly userData?: string } = {},
): boolean {
  const real = (target: string) => {
    try {
      return realpathSync(target);
    } catch {
      return resolve(target);
    }
  };
  const within = (inner: string, outer: string) => {
    const way = relative(outer, inner);
    return way === "" || (way !== ".." && !way.startsWith(`..${sep}`) && !isAbsolute(way));
  };
  const home = options.home ?? homedir();
  const folder = real(path);
  return [...PRIVATE_FOLDERS.map((name) => join(home, name)), options.userData]
    .filter((entry) => entry !== undefined)
    .map(real)
    .some((secret) => within(folder, secret) || within(secret, folder));
}

/** The variables that send a command's web requests through Jarvis's proxy, or none. */
export function proxyEnv(port: number | undefined): Record<string, string> {
  if (!port) return {};
  const proxy = `http://127.0.0.1:${port}`;
  return {
    HTTPS_PROXY: proxy,
    HTTP_PROXY: proxy,
    https_proxy: proxy,
    http_proxy: proxy,
    NO_PROXY: "",
    no_proxy: "",
  };
}

export function sandboxPolicy(options: {
  readonly config: SandboxConfig;
  readonly folders: readonly string[];
  readonly proxyPort: number | undefined;
  /**
   * Dossiers remplacés par ceux d'un assistant (issue #99) : ils restent lisibles, et seuls
   * `folders` (avec le dossier temporaire) sont en écriture, pas ceux de la configuration.
   */
  readonly readOnlyFolders?: readonly string[];
  readonly home?: string;
  readonly temp?: string;
}): SandboxPolicy {
  const home = options.home ?? homedir();
  const temp = options.temp ?? tmpdir();
  return {
    mode: options.config.mode === "preferred" ? "preferred" : "required",
    read: [
      ...SYSTEM_READ,
      ...HOME_TOOLS.map((path) => join(home, path)),
      ...options.config.readPaths,
      ...(options.readOnlyFolders ?? []),
    ],
    write: [
      ...options.folders,
      temp,
      ...DEVICES_WRITE,
      ...(options.readOnlyFolders ? [] : options.config.writePaths),
    ],
    // `ls ~` works; reading a file there still needs the folder to be opened (#79).
    list: [home],
    ...(options.proxyPort ? { proxyPort: options.proxyPort } : {}),
    env: {
      ...proxyEnv(options.proxyPort),
      // Caches that tools would write under $HOME go to the temp folder.
      npm_config_cache: join(temp, "jarvis-sandbox-cache", "npm"),
      PIP_CACHE_DIR: join(temp, "jarvis-sandbox-cache", "pip"),
      XDG_CACHE_HOME: join(temp, "jarvis-sandbox-cache", "xdg"),
      XDG_STATE_HOME: join(temp, "jarvis-sandbox-cache", "state"),
      JARVIS_SANDBOX: "1",
    },
  };
}

export function encodePolicy(policy: SandboxPolicy): string {
  return Buffer.from(JSON.stringify(policy), "utf8").toString("base64");
}

/** Shell quoting for one word. */
export function shellQuote(word: string): string {
  return `'${word.replaceAll("'", `'\\''`)}'`;
}

/** The argv that runs `argv` inside the sandbox. */
export function sandboxArgv(
  launcher: string,
  policy: SandboxPolicy,
  argv: readonly string[],
): string[] {
  return [launcher, "--policy", encodePolicy(policy), "--", ...argv];
}

/** A shell command that runs `command` (itself a shell command) inside the sandbox. */
export function sandboxShellCommand(
  launcher: string,
  policy: SandboxPolicy,
  command: string,
): string {
  return sandboxArgv(launcher, policy, ["/bin/bash", "-c", command]).map(shellQuote).join(" ");
}

/** Where the launcher is: next to the app when packaged, built by cargo in development. */
export function findSandboxLauncher(options: {
  readonly packaged: boolean;
  readonly resourcesPath: string;
  readonly appRoot: string;
  readonly override?: string;
}): string | undefined {
  const candidates = [
    ...(options.override && !options.packaged ? [options.override] : []),
    options.packaged
      ? join(options.resourcesPath, "jarvis-sandbox")
      : join(
          options.appRoot,
          "..",
          "..",
          "native",
          "jarvis-sandbox",
          "target",
          "release",
          "jarvis-sandbox",
        ),
  ];
  return candidates.find((candidate) => existsSync(candidate));
}

export function sandboxStatus(
  mode: SandboxMode,
  probe: { landlock: number; network: boolean } | undefined,
): SandboxStatus {
  if (mode === "off") return { mode, layer: "off", landlockAbi: probe?.landlock ?? 0 };
  if (!probe || probe.landlock <= 0) return { mode, layer: "unavailable", landlockAbi: 0 };
  return { mode, layer: probe.network ? "landlock" : "no-network", landlockAbi: probe.landlock };
}

/**
 * What a stdio MCP server's own configuration points to (issue #55): the folder of its command and
 * of the files it is given, read-only; the folders it is given, read-write. The configuration is
 * the user's or the agency's, so those paths are meant to be reachable.
 */
export function mcpLaunchPaths(
  command: string,
  args: readonly string[],
  exists: (path: string) => "file" | "directory" | undefined,
): { readonly read: string[]; readonly write: string[] } {
  const read = new Set<string>();
  const write = new Set<string>();
  for (const candidate of [command, ...args]) {
    if (!isAbsolute(candidate)) continue;
    const kind = exists(candidate);
    if (kind === "directory") write.add(candidate);
    else if (kind === "file") read.add(dirname(candidate));
  }
  return { read: [...read], write: [...write] };
}
