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

/** Ce qu'un assistant actif restreint pour `bash` (issue #99). */
export interface SandboxRestriction {
  /** Seuls dossiers en écriture, ou undefined : ceux de la discussion. */
  readonly folders?: readonly string[];
  /** Port d'un proxy qui ne laisse passer que les hôtes de l'assistant, ou undefined. */
  readonly proxyPort?: number;
  /** Message quand la commande ne peut pas être confinée (bac à sable indisponible). */
  readonly unconfinable: string;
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
  /** Restriction de l'assistant actif de la session, s'il en a une. */
  readonly restriction?: (
    sessionId: string,
    cwd: string,
  ) => Promise<SandboxRestriction | undefined>;
}

export function createSandboxExtension(deps: SandboxExtensionDeps): ExtensionFactory {
  return (pi) => {
    pi.on("tool_call", async (event, ctx) => {
      if (event.toolName !== "bash") return undefined;
      const input = event.input as { command?: unknown };
      if (typeof input.command !== "string") return undefined;
      const config = deps.config();
      const sessionId = ctx.sessionManager.getSessionId();
      const restriction = await deps.restriction?.(sessionId, ctx.cwd);
      const launcher = deps.launcher();
      // Un assistant qui restreint ne peut être tenu que par le bac à sable.
      if (restriction && (config.mode === "off" || !launcher || !deps.available())) {
        const refusal = { sessionId, tool: event.toolName, reason: restriction.unconfinable };
        deps.onRefused?.(refusal);
        return { block: true, reason: refusal.reason };
      }
      if (config.mode === "off") return undefined;
      if (!launcher || !deps.available()) {
        const refusal = { sessionId, tool: event.toolName, reason: deps.labels().unavailable };
        if (config.mode === "required") {
          deps.onRefused?.(refusal);
          return { block: true, reason: refusal.reason };
        }
        deps.onUnsandboxed?.(refusal);
        return undefined;
      }
      const policy = sandboxPolicy({
        config,
        folders: restriction?.folders ?? [ctx.cwd],
        proxyPort: restriction?.proxyPort ?? deps.proxyPort(),
        ...(restriction?.folders ? { readOnlyFolders: [ctx.cwd, ...config.writePaths] } : {}),
      });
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
