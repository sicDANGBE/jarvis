import type {
  RuntimeExtensionRecord,
  RuntimeSourceScope,
} from "@jarvis/session-driver/runtime-types";
import type { MessageKey, Translate } from "../../i18n";

export function extensionSourceSummary(extension: RuntimeExtensionRecord): string {
  return `${extensionScopeLabel(extension)} · ${extension.sourceInfo.origin}`;
}

export const JARVIS_TOOLS_LABEL = "Jarvis tools";
export const PI_ADDONS_LABEL = "Built into pi";

/** Extensions Jarvis itself adds to every session; switched on and off app-wide. */
export function isJarvisBuiltinExtension(extension: RuntimeExtensionRecord): boolean {
  return (
    extension.sourceInfo.source === "builtin" &&
    extension.sourceInfo.origin === "top-level" &&
    extension.sourceInfo.scope === "temporary"
  );
}

/**
 * pi's own add-ons (MCP, code mode, tool search), named `builtin:<name>`. Their switch writes
 * pi's `extensions` setting, so terminal pi follows it too.
 */
export function isPiAddonExtension(extension: RuntimeExtensionRecord): boolean {
  return extension.sourceInfo.source === "builtin" && extension.path.startsWith("builtin:");
}

export function extensionScopeLabel(extension: RuntimeExtensionRecord): string {
  if (isJarvisBuiltinExtension(extension)) return JARVIS_TOOLS_LABEL;
  if (isPiAddonExtension(extension)) return PI_ADDONS_LABEL;
  return extension.sourceInfo.scope;
}

const BUILTIN_COPY = {
  "jarvis-office": [
    "extensions.builtin.jarvis-office.title",
    "extensions.builtin.jarvis-office.description",
  ],
  "jarvis-drawio": [
    "extensions.builtin.jarvis-drawio.title",
    "extensions.builtin.jarvis-drawio.description",
  ],
  "jarvis-browser": [
    "extensions.builtin.jarvis-browser.title",
    "extensions.builtin.jarvis-browser.description",
  ],
  "jarvis-thread-orchestration": [
    "extensions.builtin.jarvis-thread-orchestration.title",
    "extensions.builtin.jarvis-thread-orchestration.description",
  ],
  "jarvis-scheduled-tasks": [
    "extensions.builtin.jarvis-scheduled-tasks.title",
    "extensions.builtin.jarvis-scheduled-tasks.description",
  ],
  "jarvis-watches": [
    "extensions.builtin.jarvis-watches.title",
    "extensions.builtin.jarvis-watches.description",
  ],
  codemode: ["extensions.builtin.codemode.title", "extensions.builtin.codemode.description"],
  mcp: ["extensions.builtin.mcp.title", "extensions.builtin.mcp.description"],
  "tool-search": [
    "extensions.builtin.tool-search.title",
    "extensions.builtin.tool-search.description",
  ],
} as const satisfies Record<string, readonly [MessageKey, MessageKey]>;

/** Name and description in the user's language for what Jarvis and pi ship; a package keeps its own. */
export function extensionCopy(
  extension: RuntimeExtensionRecord,
  t: Translate,
): { readonly title: string; readonly description: string | undefined } {
  if (isJarvisBuiltinExtension(extension) || isPiAddonExtension(extension)) {
    const name = Object.keys(BUILTIN_COPY).find((key) =>
      new RegExp(`(^|[^\\w-])${key}($|[^\\w-])`).test(extension.path),
    ) as keyof typeof BUILTIN_COPY | undefined;
    if (name) {
      const [title, description] = BUILTIN_COPY[name];
      return { title: t(title), description: t(description) };
    }
  }
  return { title: extension.displayName, description: extension.description };
}

/** Group heading for where a skill or extension was discovered. */
export function sourceScopeGroupLabel(scope: RuntimeSourceScope): string {
  switch (scope) {
    case "project":
      return "Workspace";
    case "user":
      return "User";
    case "temporary":
      return "This session";
  }
}

export function extensionGroupLabel(extension: RuntimeExtensionRecord): string {
  if (isJarvisBuiltinExtension(extension)) return JARVIS_TOOLS_LABEL;
  if (isPiAddonExtension(extension)) return PI_ADDONS_LABEL;
  return sourceScopeGroupLabel(extension.sourceInfo.scope);
}
