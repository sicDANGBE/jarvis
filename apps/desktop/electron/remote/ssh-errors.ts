import { mainT } from "../i18n/main-messages";

/** Printed by Jarvis's remote scripts, so the reason does not depend on the remote language. */
export const NODE_MISSING = "JARVIS_NODE_MISSING";
export const PI_MISSING = "JARVIS_PI_MISSING";

/** What went wrong on an SSH host, in words the user can act on. Never shows the command itself. */
export function describeSshFailure(host: string, failure: unknown, output?: string): string {
  const error = failure as { code?: unknown; stderr?: unknown; killed?: boolean } | undefined;
  const text = output ?? (typeof error?.stderr === "string" ? error.stderr : "");
  if (error?.code === "ENOENT") return mainT("ssh.missing");
  if (text.includes(NODE_MISSING)) return mainT("ssh.nodeMissing", { host });
  if (text.includes(PI_MISSING)) return mainT("ssh.piMissing", { host });
  if (/host key verification failed|identification has changed/i.test(text))
    return mainT("ssh.hostKey", { host });
  if (/permission denied \(|too many authentication failures/i.test(text))
    return mainT("ssh.denied", { host });
  if (
    error?.killed ||
    /could not resolve|timed out|connection refused|no route to host|network is unreachable/i.test(
      text,
    )
  )
    return mainT("ssh.unreachable", { host });
  if (/ENOENT|EACCES|Not a directory/.test(text)) return mainT("ssh.folder", { host });
  const detail = text.trim().split("\n").at(-1)?.slice(0, 300);
  return mainT("ssh.failed", { host, detail: detail || String(error?.code ?? "?") });
}
