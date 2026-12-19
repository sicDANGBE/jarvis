/**
 * Settings › SSH: read and edit the user's OpenSSH configuration (`~/.ssh/config` and the files it
 * includes). Jarvis edits one `Host` block at a time and keeps every other line as it was; each
 * write leaves the previous version next to the file (`<file>.jarvis.bak`).
 *
 * Options that make ssh run a local program (ProxyCommand, LocalCommand…) are never written from
 * the interface: a compromised renderer must not be able to plant a command. Existing ones are
 * shown and kept as they are.
 */
import { execFile } from "node:child_process";
import { chmod, mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { glob } from "glob";

import { mainT } from "../i18n/main-messages";
import type {
  SshConfigOption,
  SshConfigState,
  SshHostEntry,
  SshHostInput,
  SshKeyInfo,
  SshTestResult,
} from "../../contracts/ssh";
import { describeSshFailure } from "./ssh-errors";

const execFileAsync = promisify(execFile);

export const SSH_ALIAS_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const KEY_PATTERN = /^[A-Za-z][A-Za-z0-9]{1,63}$/;
const KEY_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
/** Options that run a local program, or change which files ssh reads. */
const PROTECTED_KEYS = new Set([
  "proxycommand",
  "localcommand",
  "permitlocalcommand",
  "knownhostscommand",
  "include",
  "host",
  "match",
]);
const MAX_INCLUDED_FILES = 128;

export function defaultSshConfigPath(): string {
  return path.join(homedir(), ".ssh", "config");
}

/**
 * ssh reads `~/.ssh/config` from the account's home, not from `$HOME`. When the two differ,
 * Jarvis names the file it shows, so ssh uses the same one. `-F` also skips the system-wide file,
 * hence only in that case.
 */
function configArgs(): string[] {
  let accountHome: string | undefined;
  try {
    accountHome = userInfo().homedir;
  } catch {
    accountHome = undefined;
  }
  return accountHome && path.resolve(accountHome) !== path.resolve(homedir())
    ? ["-F", defaultSshConfigPath()]
    : [];
}

/** Whether the interface may write this option; other ones are kept but never written. */
export function isProtectedSshOption(key: string): boolean {
  return PROTECTED_KEYS.has(key.toLowerCase());
}

interface ParsedLine {
  readonly keyword: string | undefined;
  readonly values: readonly string[];
  /** The raw value text, without the keyword or a trailing comment. */
  readonly rawValue: string;
}

function parseLine(line: string): ParsedLine {
  const normalized = line.replace(/^(\s*[A-Za-z]+)\s*=\s*/, "$1 ");
  const tokens = normalized.match(/"[^"\r\n]*"|'[^'\r\n]*'|[^\s]+/g) ?? [];
  const first = tokens.shift();
  if (!first || first.startsWith("#")) return { keyword: undefined, values: [], rawValue: "" };
  const values: string[] = [];
  for (const token of tokens) {
    if (token.startsWith("#")) break;
    values.push(token.replace(/^(["'])(.*)\1$/, "$2"));
  }
  return { keyword: first.toLowerCase(), values, rawValue: values.join(" ") };
}

interface Block {
  readonly kind: "host" | "match";
  readonly patterns: readonly string[];
  readonly start: number;
  /** Exclusive. */
  readonly end: number;
  readonly options: readonly SshConfigOption[];
}

/** Host and Match blocks of one file, with their line ranges. */
function blocksOf(lines: readonly string[]): Block[] {
  const blocks: Block[] = [];
  let current: { kind: "host" | "match"; patterns: string[]; start: number } | undefined;
  let options: SshConfigOption[] = [];
  const close = (end: number) => {
    if (current) blocks.push({ ...current, end, options });
  };
  lines.forEach((line, index) => {
    const parsed = parseLine(line);
    if (parsed.keyword === "host" || parsed.keyword === "match") {
      close(index);
      current = { kind: parsed.keyword, patterns: [...parsed.values], start: index };
      options = [];
      return;
    }
    if (current && parsed.keyword) {
      const key = line.trim().split(/[\s=]/, 1)[0] ?? parsed.keyword;
      options.push({ key, value: parsed.rawValue });
    }
  });
  close(lines.length);
  return blocks;
}

function within(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/** The files ssh reads, in order: the main file, then each Include as it appears. */
async function configFiles(configPath: string): Promise<string[]> {
  const files: string[] = [];
  const sshDir = path.dirname(configPath);
  async function visit(file: string): Promise<void> {
    const absolute = path.resolve(file);
    if (files.includes(absolute) || files.length >= MAX_INCLUDED_FILES) return;
    let source: string;
    try {
      source = await readFile(absolute, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    files.push(absolute);
    for (const line of source.split(/\r?\n/)) {
      const parsed = parseLine(line);
      if (parsed.keyword !== "include") continue;
      for (const pattern of parsed.values) {
        const expanded = pattern.startsWith("~/")
          ? path.join(homedir(), pattern.slice(2))
          : path.resolve(sshDir, pattern);
        const matches = await glob(expanded.replaceAll("\\", "/"), { nodir: true });
        for (const included of matches.sort()) await visit(included);
      }
    }
  }
  await visit(configPath);
  return files;
}

async function listKeys(sshDir: string): Promise<SshKeyInfo[]> {
  let names: string[];
  try {
    names = await readdir(sshDir);
  } catch {
    return [];
  }
  const keys: SshKeyInfo[] = [];
  for (const name of names.filter((entry) => entry.endsWith(".pub")).sort()) {
    const privateName = name.slice(0, -4);
    if (!names.includes(privateName)) continue;
    // Only the public half is read; the private key never leaves its file.
    const publicKey = (await readFile(path.join(sshDir, name), "utf8").catch(() => "")).trim();
    keys.push({
      name: privateName,
      path: path.join(sshDir, privateName),
      type: publicKey.split(/\s+/, 1)[0] ?? "",
      publicKey,
    });
  }
  return keys;
}

/** Every Host and Match block of the configuration, and the user's key pairs. */
export async function readSshConfig(configPath = defaultSshConfigPath()): Promise<SshConfigState> {
  const sshDir = path.dirname(configPath);
  const files = await configFiles(configPath);
  const hosts: SshHostEntry[] = [];
  for (const file of files) {
    const lines = (await readFile(file, "utf8")).split(/\r?\n/);
    for (const block of blocksOf(lines)) {
      const alias = block.patterns.length === 1 ? block.patterns[0] : undefined;
      const concrete =
        block.kind === "host" && alias !== undefined && SSH_ALIAS_PATTERN.test(alias);
      hosts.push({
        kind: block.kind,
        patterns: block.patterns,
        file,
        line: block.start + 1,
        options: block.options,
        editable: concrete && within(sshDir, file),
      });
    }
  }
  return {
    configPath,
    exists: files.length > 0,
    hosts,
    keys: await listKeys(sshDir),
  };
}

function quote(value: string): string {
  return /\s/.test(value) ? `"${value}"` : value;
}

/** Validates what the interface sends; throws in words the user can act on. */
export function validateSshHostInput(raw: unknown): SshHostInput {
  if (!raw || typeof raw !== "object") throw new Error("Invalid SSH host");
  const input = raw as Record<string, unknown>;
  const alias = typeof input.alias === "string" ? input.alias.trim() : "";
  if (!SSH_ALIAS_PATTERN.test(alias)) throw new Error(mainT("sshConfig.badAlias"));
  const originalAlias =
    typeof input.originalAlias === "string" && input.originalAlias
      ? input.originalAlias
      : undefined;
  if (originalAlias !== undefined && !SSH_ALIAS_PATTERN.test(originalAlias))
    throw new Error("Invalid SSH host");
  if (!Array.isArray(input.options) || input.options.length > 64)
    throw new Error("Invalid SSH options");
  const options: SshConfigOption[] = [];
  for (const entry of input.options as unknown[]) {
    const option = entry as Record<string, unknown> | null;
    const key = typeof option?.key === "string" ? option.key.trim() : "";
    const value = typeof option?.value === "string" ? option.value.trim() : "";
    if (!key && !value) continue;
    if (!KEY_PATTERN.test(key)) throw new Error(mainT("sshConfig.badOption", { key: key || "?" }));
    if (isProtectedSshOption(key)) throw new Error(mainT("sshConfig.protectedOption", { key }));
    if (!value || value.length > 1024 || /[\0\r\n"]/.test(value))
      throw new Error(mainT("sshConfig.badValue", { key }));
    options.push({ key, value });
  }
  return { alias, ...(originalAlias ? { originalAlias } : {}), options };
}

interface Located {
  readonly file: string;
  readonly lines: string[];
  readonly block: Block;
}

async function locate(configPath: string, alias: string): Promise<Located | undefined> {
  for (const file of await configFiles(configPath)) {
    const lines = (await readFile(file, "utf8")).split(/\r?\n/);
    const block = blocksOf(lines).find(
      (candidate) =>
        candidate.kind === "host" &&
        candidate.patterns.length === 1 &&
        candidate.patterns[0] === alias,
    );
    if (block) return { file, lines, block };
  }
  return undefined;
}

async function aliasTaken(configPath: string, alias: string): Promise<boolean> {
  for (const file of await configFiles(configPath)) {
    const lines = (await readFile(file, "utf8")).split(/\r?\n/);
    if (blocksOf(lines).some((block) => block.kind === "host" && block.patterns.includes(alias)))
      return true;
  }
  return false;
}

/** Writes a file atomically, readable by its owner only, after saving the previous version. */
async function writeConfig(
  file: string,
  lines: readonly string[],
  previous?: string,
): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  if (previous !== undefined)
    await writeFile(`${file}.jarvis.bak`, previous, { encoding: "utf8", mode: 0o600 });
  const temporary = `${file}.jarvis-${process.pid}-${Date.now()}.tmp`;
  const text = `${lines.join("\n").replace(/\n+$/, "")}\n`;
  await writeFile(temporary, text, { encoding: "utf8", mode: 0o600 });
  await chmod(temporary, 0o600);
  await rename(temporary, file);
}

function renderBlock(input: SshHostInput, kept: readonly string[], indent: string): string[] {
  return [
    `Host ${input.alias}`,
    ...input.options.map((option) => `${indent}${option.key} ${quote(option.value)}`),
    ...kept,
  ];
}

/** Adds a host, or replaces the block of `originalAlias`, keeping its protected options. */
export async function saveSshHost(
  input: SshHostInput,
  configPath = defaultSshConfigPath(),
): Promise<SshConfigState> {
  const sshDir = path.dirname(configPath);
  const target = input.originalAlias ?? input.alias;
  const existing = input.originalAlias ? await locate(configPath, input.originalAlias) : undefined;
  if (input.originalAlias && !existing)
    throw new Error(mainT("sshConfig.gone", { alias: input.originalAlias }));
  if (input.alias !== target || !existing) {
    if (await aliasTaken(configPath, input.alias))
      throw new Error(mainT("sshConfig.taken", { alias: input.alias }));
  }
  if (existing) {
    if (!within(sshDir, existing.file)) throw new Error(mainT("sshConfig.outside"));
    const { lines, block, file } = existing;
    const body = lines.slice(block.start + 1, block.end);
    const indent = body.find((line) => /^\s+\S/.test(line))?.match(/^\s+/)?.[0] ?? "    ";
    // Comments, blank lines and protected options stay where they were; options are replaced.
    const kept = body.filter((line) => {
      const parsed = parseLine(line);
      return parsed.keyword === undefined || isProtectedSshOption(parsed.keyword);
    });
    const next = [
      ...lines.slice(0, block.start),
      ...renderBlock(input, kept, indent),
      ...lines.slice(block.end),
    ];
    await writeConfig(file, next, lines.join("\n"));
    return readSshConfig(configPath);
  }
  let previous: string | undefined;
  try {
    previous = await readFile(configPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const lines = previous === undefined ? [] : previous.replace(/\n+$/, "").split(/\r?\n/);
  // ssh keeps the first value it reads: a new host goes before the catch-all `Host *`.
  const catchAll = blocksOf(lines).find(
    (block) => block.kind === "host" && block.patterns.includes("*"),
  );
  const block = renderBlock(input, [], "    ");
  const next = catchAll
    ? [...lines.slice(0, catchAll.start), ...block, "", ...lines.slice(catchAll.start)]
    : [...lines, ...(lines.length > 0 && lines.at(-1)?.trim() !== "" ? [""] : []), ...block];
  await writeConfig(configPath, next, previous);
  return readSshConfig(configPath);
}

/** Removes a host's block (and the blank line after it). */
export async function deleteSshHost(
  alias: string,
  configPath = defaultSshConfigPath(),
): Promise<SshConfigState> {
  if (!SSH_ALIAS_PATTERN.test(alias)) throw new Error("Invalid SSH host");
  const existing = await locate(configPath, alias);
  if (!existing) throw new Error(mainT("sshConfig.gone", { alias }));
  if (!within(path.dirname(configPath), existing.file)) throw new Error(mainT("sshConfig.outside"));
  const { lines, block, file } = existing;
  let end = block.end;
  while (end > block.start + 1 && lines[end - 1]?.trim() === "") end -= 1;
  if (lines[end]?.trim() === "") end += 1;
  await writeConfig(file, [...lines.slice(0, block.start), ...lines.slice(end)], lines.join("\n"));
  return readSshConfig(configPath);
}

/** What ssh will really use for a host (`ssh -G`, which reads the configuration and connects to nothing). */
export async function sshEffectiveOptions(alias: string): Promise<SshConfigOption[]> {
  if (!SSH_ALIAS_PATTERN.test(alias)) throw new Error("Invalid SSH host");
  const { stdout } = await execFileAsync("ssh", [...configArgs(), "-G", alias], {
    windowsHide: true,
    timeout: 5000,
    maxBuffer: 1024 * 1024,
  }).catch((error: unknown) => {
    throw new Error(describeSshFailure(alias, error));
  });
  return stdout
    .split(/\r?\n/)
    .map((line) => {
      const space = line.indexOf(" ");
      return space > 0 ? { key: line.slice(0, space), value: line.slice(space + 1) } : undefined;
    })
    .filter((option): option is SshConfigOption => option !== undefined);
}

/** The first machine ssh contacts for a host: its ProxyJump's first hop, or the host itself. */
export function sshFirstHop(options: readonly SshConfigOption[]): { host: string; port: number } {
  const get = (key: string) => options.find((option) => option.key === key)?.value;
  const jump = get("proxyjump");
  if (jump && jump !== "none") {
    const first = (jump.split(",")[0] ?? "").replace(/^ssh:\/\//, "");
    const withoutUser = first.includes("@") ? first.slice(first.lastIndexOf("@") + 1) : first;
    const match = /^\[([^\]]+)\](?::(\d+))?$|^([^:]+)(?::(\d+))?$/.exec(withoutUser);
    const host = match?.[1] ?? match?.[3] ?? withoutUser;
    const port = Number(match?.[2] ?? match?.[4] ?? 22);
    return { host, port };
  }
  return { host: get("hostname") ?? "", port: Number(get("port") ?? 22) };
}

/** Creates an ed25519 key pair in ~/.ssh, without a passphrase, readable by its owner only. */
export async function generateSshKey(
  name: string,
  configPath = defaultSshConfigPath(),
): Promise<SshConfigState> {
  if (!KEY_NAME_PATTERN.test(name) || name.endsWith(".pub"))
    throw new Error(mainT("sshConfig.badKeyName"));
  const sshDir = path.dirname(configPath);
  await mkdir(sshDir, { recursive: true, mode: 0o700 });
  const keyPath = path.join(sshDir, name);
  const existing = await readdir(sshDir);
  if (existing.includes(name) || existing.includes(`${name}.pub`))
    throw new Error(mainT("sshConfig.keyExists", { name }));
  await execFileAsync(
    "ssh-keygen",
    ["-q", "-t", "ed25519", "-N", "", "-C", `jarvis-${name}`, "-f", keyPath],
    { windowsHide: true, timeout: 15000 },
  );
  return readSshConfig(configPath);
}

/** Connects once without prompting (`BatchMode`) and runs `true`; the reason in words if it fails. */
export async function testSshConnection(alias: string): Promise<SshTestResult> {
  if (!SSH_ALIAS_PATTERN.test(alias)) throw new Error("Invalid SSH host");
  const started = Date.now();
  try {
    await execFileAsync(
      "ssh",
      [...configArgs(), "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", alias, "true"],
      { windowsHide: true, timeout: 15000 },
    );
    return { ok: true, durationMs: Date.now() - started };
  } catch (error) {
    return { ok: false, message: describeSshFailure(alias, error) };
  }
}
