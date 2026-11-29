import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * Whether to show « Nouveautés » on this launch (issue #49): once after the version changes.
 * A first installation records the version without showing anything.
 */
export async function takeReleaseNotice(filePath: string, version: string): Promise<boolean> {
  let previous: string | undefined;
  try {
    const parsed = JSON.parse(await readFile(filePath, "utf8")) as { version?: unknown };
    previous = typeof parsed.version === "string" ? parsed.version : undefined;
  } catch {
    previous = undefined;
  }
  if (previous === version) return false;
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify({ version })}\n`, { mode: 0o600 });
  return previous !== undefined;
}
