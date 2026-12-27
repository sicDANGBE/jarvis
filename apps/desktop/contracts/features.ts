/**
 * Jarvis's own functions shown as built-in packages (issue #75): shipped with the application,
 * switched on and off from the Packages page. The core (threads, files, models, approvals, usage)
 * is never in this list.
 */
export const builtinPackageIds = [
  "terminal",
  "review",
  "worktrees",
  "ssh",
  "browser",
  "drawio",
  "documents",
  "mail",
] as const;
export type BuiltinPackageId = (typeof builtinPackageIds)[number];

/** Functions that also give the agent tools, through a built-in extension. */
export const builtinPackageExtensions: Partial<Readonly<Record<BuiltinPackageId, string>>> = {
  browser: "jarvis-browser",
  drawio: "jarvis-drawio",
  documents: "jarvis-office",
  mail: "jarvis-mail",
};

export function isBuiltinPackageId(value: unknown): value is BuiltinPackageId {
  return builtinPackageIds.includes(value as BuiltinPackageId);
}
