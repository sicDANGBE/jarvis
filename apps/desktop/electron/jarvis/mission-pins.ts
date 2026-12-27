/**
 * Automations (issue #84, decision D28): a command approved once runs later outside the sandbox
 * without the user. The scripts and programs it names in the mission's folder are pinned
 * (SHA-256) when the user approves it; if one changed since, the run is refused and saving the
 * mission asks again. Otherwise the agent, confined to the sandbox, could rewrite such a script
 * and have it run on the computer.
 */
import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const SCRIPT_NAME = /\.(sh|bash|zsh|py|js|mjs|cjs|ts|pl|rb|php|lua)$/i;

/** The words of a command that could name a file: quotes and shell operators taken apart. */
function candidateNames(command: string): Set<string> {
  return new Set(
    command
      .split(/[\s;&|()<>"'=`]+/)
      .map((word) => word.trim())
      .filter((word) => word && !word.startsWith("$") && !word.startsWith("-")),
  );
}

async function isProgram(path: string, mode: number): Promise<boolean> {
  if ((mode & (constants.S_IXUSR | constants.S_IXGRP | constants.S_IXOTH)) !== 0) return true;
  if (SCRIPT_NAME.test(path)) return true;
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

/** Digests of the scripts and programs the command names, by absolute path. */
export async function pinCommandScripts(
  command: string,
  cwd: string,
): Promise<Record<string, string>> {
  const pins: Record<string, string> = {};
  for (const name of candidateNames(command)) {
    const path = resolve(cwd, name.startsWith("~/") ? join(homedir(), name.slice(2)) : name);
    const info = await stat(path).catch(() => undefined);
    if (!info?.isFile()) continue;
    if (await isProgram(path, info.mode)) pins[path] = await digest(path);
  }
  return pins;
}

export function samePins(
  a: Readonly<Record<string, string>> | undefined,
  b: Readonly<Record<string, string>>,
): boolean {
  const left = Object.entries(a ?? {});
  return left.length === Object.keys(b).length && left.every(([path, hash]) => b[path] === hash);
}
