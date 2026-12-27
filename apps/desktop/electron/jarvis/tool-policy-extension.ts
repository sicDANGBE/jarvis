/**
 * Outils validés par l'agence (issue #33, décision D13).
 *
 * Extension cachée, toujours chargée. Avec `tools.allowed` dans la configuration de l'agence :
 * - au début de la session et avant chaque tour, les outils non validés sont retirés des outils
 *   actifs : le modèle ne les voit pas ;
 * - un appel qui viendrait quand même (outil ajouté en cours de tour) est refusé sur `tool_call`,
 *   avant toute demande d'accord.
 * Sans liste, tous les outils restent disponibles.
 */
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

import { toolAllowed } from "../../contracts/tool-policy";

export interface ToolPolicyDeps {
  readonly allowed: () => readonly string[] | undefined;
  readonly refusal: (tool: string) => string;
  readonly audit?: (sessionId: string, tool: string) => void;
}

export function createToolPolicyExtension(deps: ToolPolicyDeps): ExtensionFactory {
  return (pi) => {
    const filter = () => {
      const allowed = deps.allowed();
      if (!allowed) return;
      const current = pi.getActiveTools();
      const next = current.filter((tool) => toolAllowed(tool, allowed));
      if (next.length !== current.length) pi.setActiveTools(next);
    };
    pi.on("session_start", () => {
      filter();
    });
    pi.on("before_agent_start", () => {
      filter();
    });
    pi.on("tool_call", (event, ctx) => {
      if (toolAllowed(event.toolName, deps.allowed())) return undefined;
      deps.audit?.(ctx.sessionManager.getSessionId(), event.toolName);
      return { block: true, reason: deps.refusal(event.toolName) };
    });
  };
}
