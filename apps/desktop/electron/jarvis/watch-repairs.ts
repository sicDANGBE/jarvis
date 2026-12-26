/**
 * Repairs approved in advance for a watch (decision D27).
 *
 * The user, away, cannot approve the command that gets a watched job going again. When the watch
 * starts they may approve **one exact command**, for that watch only. This is the only way
 * `host_command` runs without someone in front of the screen, so the approval is narrow:
 * - same tool, same text, same folder, same discussion, while the watch lives, a few times;
 * - the scripts the command names are pinned: one that changed since asks again;
 * - a command Jarvis cannot read in full (variables, wildcards, `cd`…) is refused in advance;
 * - refusals are judged before it and always win (`approvals.ts`);
 * - it is only kept in memory: closing Jarvis withdraws it, and no file can forge one.
 */
import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";

import { MAX_REPAIR_COMMAND, MAX_WATCH_REPAIRS, type WatchRepair } from "../../contracts/watches";

export type RepairTool = "bash" | "host_command";

export interface RepairRequest {
  readonly tool: RepairTool;
  readonly command: string;
}

/** The repair asked for by a `start_watch` call; undefined when there is none. */
export function repairRequest(input: unknown): RepairRequest | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const { repair_command: command, repair_outside_sandbox: outside } = input as Record<
    string,
    unknown
  >;
  if (typeof command !== "string" || !command.trim()) return undefined;
  return { tool: outside === true ? "host_command" : "bash", command: command.trim() };
}

const CHANGES_MEANING = new Set(["cd", "pushd", "popd", "eval", "alias", "export", "set"]);

/** Runs the files it is given, whatever their name. */
const INTERPRETER =
  /^(sh|bash|dash|zsh|ksh|fish|source|\.|ssh|python[\d.]*|node|deno|bun|perl|ruby|php|lua)$/;

/**
 * Words of a command, quotes removed and files it only writes to (`> file`) left out; undefined when what it runs cannot be told from its text
 * (expansions, wildcards, several lines, hidden characters, change of folder).
 */
export function commandWords(command: string): readonly string[] | undefined {
  if (command.length > MAX_REPAIR_COMMAND) return undefined;
  if (/[$`\\*?[\]{}!#\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|<>/u.test(command)) return undefined;
  const words: string[] = [];
  let word = "";
  let quote = "";
  let written = false;
  const endWord = () => {
    if (word && !written) words.push(word);
    if (word) written = false;
    word = "";
  };
  for (const char of command) {
    if (quote) {
      if (char === quote) quote = "";
      else word += char;
    } else if (char === '"' || char === "'") quote = char;
    else if (/[\s;&|()<>]/.test(char)) {
      endWord();
      if (char === ">") written = true;
      else if (/[;|()<]/.test(char)) written = false;
    } else word += char;
  }
  if (quote) return undefined;
  endWord();
  return words.some((entry) => CHANGES_MEANING.has(entry)) ? undefined : words;
}

const SCRIPT_NAME = /\.(sh|bash|zsh|py|js|mjs|cjs|ts|pl|rb|php|lua)$/i;

/** Digests of the scripts and programs the command names, by path. */
async function pinScripts(
  words: readonly string[],
  cwd: string,
): Promise<ReadonlyMap<string, string>> {
  const pins = new Map<string, string>();
  // `bash -c "./a.sh now"` and `--script=./a.sh` name a script inside a word.
  const names = new Set(words.flatMap((word) => [word, ...word.split(/[\s;&|()<>"'=]+/)]));
  const interpreted = [...names].some((name) => INTERPRETER.test(basename(name)));
  for (const name of names) {
    if (!name) continue;
    const path = resolve(cwd, name.startsWith("~/") ? join(homedir(), name.slice(2)) : name);
    const info = await stat(path).catch(() => undefined);
    if (!info?.isFile()) continue;
    const program =
      interpreted ||
      (info.mode & (constants.S_IXUSR | constants.S_IXGRP | constants.S_IXOTH)) !== 0 ||
      SCRIPT_NAME.test(path) ||
      (await startsWithShebang(path));
    // A log or a video the command only reads may change; what it runs may not.
    if (program) pins.set(path, await digest(path));
  }
  return pins;
}

async function startsWithShebang(path: string): Promise<boolean> {
  const handle = await open(path, "r").catch(() => undefined);
  if (!handle) return false;
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(2), 0, 2, 0);
    return bytesRead === 2 && buffer.toString("latin1") === "#!";
  } finally {
    await handle.close();
  }
}

async function digest(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

function samePins(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
  return a.size === b.size && [...a].every(([path, hash]) => b.get(path) === hash);
}

/** What the user is shown and approves, scripts pinned as they were at that moment. */
export interface PreparedRepair extends RepairRequest {
  readonly cwd: string;
  readonly pins: ReadonlyMap<string, string>;
}

interface Grant extends PreparedRepair {
  readonly sessionId: string;
  readonly usesLeft: number;
}

/** Pins the scripts before the user is asked: a later change is then noticed. */
export async function prepareRepair(request: RepairRequest, cwd: string): Promise<PreparedRepair> {
  const words = commandWords(request.command);
  if (!words) throw new Error("This command cannot be approved in advance.");
  return { ...request, cwd, pins: await pinScripts(words, cwd) };
}

export class WatchRepairs {
  /** Approved by the user, waiting for the `start_watch` call they answered. */
  private readonly approved = new Map<string, PreparedRepair>();
  private readonly grants = new Map<string, Grant>();
  private readonly listeners = new Set<() => void>();

  onChange(listener: () => void): void {
    this.listeners.add(listener);
  }

  /** Only the approval extension calls this, once the user said yes to this very call. */
  approve(toolCallId: string, repair: PreparedRepair): void {
    this.approved.set(toolCallId, repair);
  }

  /** The approval given to this call, usable once. */
  take(toolCallId: string): PreparedRepair | undefined {
    const repair = this.approved.get(toolCallId);
    this.approved.delete(toolCallId);
    return repair;
  }

  grant(watchId: string, sessionId: string, repair: PreparedRepair): void {
    this.grants.set(watchId, { ...repair, sessionId, usesLeft: MAX_WATCH_REPAIRS });
  }

  withdraw(watchId: string): void {
    this.grants.delete(watchId);
  }

  of(watchId: string): WatchRepair | undefined {
    const grant = this.grants.get(watchId);
    return grant
      ? {
          command: grant.command,
          outsideSandbox: grant.tool === "host_command",
          usesLeft: grant.usesLeft,
        }
      : undefined;
  }

  /** Is this action a repair approved in advance? Counts one use when it is. */
  async use(
    sessionId: string,
    tool: string,
    command: string,
    cwd: string,
    isAlive: (watchId: string) => boolean,
  ): Promise<boolean> {
    for (const [watchId, { pins }] of [...this.grants]) {
      const matches = (grant: Grant | undefined): grant is Grant =>
        grant !== undefined &&
        grant.sessionId === sessionId &&
        grant.tool === tool &&
        grant.command === command.trim() &&
        grant.cwd === cwd &&
        grant.usesLeft > 0 &&
        isAlive(watchId);
      if (!matches(this.grants.get(watchId))) continue;
      const now = await pinScripts(commandWords(command.trim()) ?? [], cwd).catch(() => undefined);
      // Read again after waiting: the user may have stopped the watch meanwhile.
      const grant = this.grants.get(watchId);
      if (!now || !samePins(pins, now) || !matches(grant)) continue;
      this.grants.set(watchId, { ...grant, usesLeft: grant.usesLeft - 1 });
      for (const listener of this.listeners) listener();
      return true;
    }
    return false;
  }
}
