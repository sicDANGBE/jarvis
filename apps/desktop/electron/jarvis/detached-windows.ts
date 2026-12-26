/**
 * Threads opened in their own window (issue #86), kept so the windows come back at the next start.
 * The file holds only ids and window positions, in Jarvis's data folder.
 */
import { readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";

export interface DetachedWindowBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface DetachedWindowRecord {
  readonly workspaceId: string;
  readonly sessionId: string;
  readonly bounds?: DetachedWindowBounds;
}

const MAX_WINDOWS = 12;

export function detachedWindowsPath(userDataDir: string): string {
  return path.join(userDataDir, "detached-windows.json");
}

function isBounds(value: unknown): value is DetachedWindowBounds {
  if (typeof value !== "object" || value === null) return false;
  const bounds = value as Record<string, unknown>;
  return (
    ["x", "y", "width", "height"].every((key) => Number.isFinite(bounds[key])) &&
    (bounds.width as number) >= 200 &&
    (bounds.height as number) >= 200
  );
}

function isRecord(value: unknown): value is DetachedWindowRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.workspaceId === "string" &&
    record.workspaceId.length > 0 &&
    typeof record.sessionId === "string" &&
    record.sessionId.length > 0 &&
    (record.bounds === undefined || isBounds(record.bounds))
  );
}

/** The saved windows; none when the file is missing or not understood. */
export function parseDetachedWindows(text: string): DetachedWindowRecord[] {
  try {
    const value: unknown = JSON.parse(text);
    const windows = (value as { version?: unknown; windows?: unknown }).windows;
    if ((value as { version?: unknown }).version !== 1 || !Array.isArray(windows)) return [];
    return windows.filter(isRecord).slice(0, MAX_WINDOWS);
  } catch {
    return [];
  }
}

export function readDetachedWindows(filePath: string): DetachedWindowRecord[] {
  try {
    return parseDetachedWindows(readFileSync(filePath, "utf8"));
  } catch {
    return [];
  }
}

export async function writeDetachedWindows(
  filePath: string,
  windows: readonly DetachedWindowRecord[],
): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.tmp`;
  await writeFile(
    temporary,
    `${JSON.stringify({ version: 1, windows: windows.slice(0, MAX_WINDOWS) }, null, 2)}\n`,
    { mode: 0o600 },
  );
  await rename(temporary, filePath);
}
