/**
 * Fait passer l'outil `bash` de Pi par le bac à sable (issue #55) : sur `tool_call`, la commande
 * devient `jarvis-sandbox --policy … -- /bin/bash -c <commande>`. Pi garde une copie des
 * arguments d'origine pour la conversation : l'utilisateur voit sa commande, pas l'enveloppe.
 * Chargée après le coffre, la commande contient déjà les valeurs des secrets autorisés.
 */
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

import { sandboxPolicy, sandboxShellCommand, type SandboxConfig } from "./sandbox";

export interface SandboxRefusal {
  readonly sessionId: string;
  readonly tool: string;
  readonly reason: string;
}

export interface SandboxExtensionDeps {
  readonly config: () => SandboxConfig;
  /** Chemin du lanceur, ou undefined s'il n'est pas disponible. */
  readonly launcher: () => string | undefined;
  /** Faux : ce poste ne peut pas appliquer Landlock. */
  readonly available: () => boolean;
  readonly proxyPort: () => number | undefined;
  readonly labels: () => { readonly unavailable: string; readonly refused: string };
  readonly onRefused?: (refusal: SandboxRefusal) => void;
  readonly onUnsandboxed?: (refusal: SandboxRefusal) => void;
}

export function createSandboxExtension(deps: SandboxExtensionDeps): ExtensionFactory {
  return (pi) => {
    pi.on("tool_call", (event, ctx) => {
      if (event.toolName !== "bash") return undefined;
      const input = event.input as { command?: unknown };
      if (typeof input.command !== "string") return undefined;
      const config = deps.config();
      if (config.mode === "off") return undefined;
      const sessionId = ctx.sessionManager.getSessionId();
      const launcher = deps.launcher();
      if (!launcher || !deps.available()) {
        const refusal = { sessionId, tool: event.toolName, reason: deps.labels().unavailable };
        if (config.mode === "required") {
          deps.onRefused?.(refusal);
          return { block: true, reason: refusal.reason };
        }
        deps.onUnsandboxed?.(refusal);
        return undefined;
      }
      const policy = sandboxPolicy({ config, folders: [ctx.cwd], proxyPort: deps.proxyPort() });
      input.command = sandboxShellCommand(launcher, policy, input.command);
      return undefined;
    });
    // A refusal looks like ordinary file rights: say whose it is, and what the user can do.
    pi.on("tool_result", (event) => {
      if (event.toolName !== "bash" || deps.config().mode === "off" || !deps.available()) return;
      const refused = event.content.some(
        (part) =>
          part.type === "text" &&
          /permission (denied|non accordée|refusée)|permission refusée/i.test(part.text),
      );
      if (!refused) return;
      return {
        content: [...event.content, { type: "text" as const, text: deps.labels().refused }],
      };
    });
  };
}
