/**
 * Validation des actions de l'agent avant chaque outil (issue #53).
 *
 * Extension cachée, toujours chargée : sur `tool_call`, les règles plancher puis le mode de la
 * discussion décident. Quand il faut un accord, la demande passe par l'interface d'extension de
 * Pi, que Jarvis affiche dans l'application ; elle expire (jamais d'attente sans fin) et, sans
 * interface, l'action est refusée. L'agent reçoit la raison d'un refus. Chaque décision part au
 * journal d'audit (#31).
 */
import { isAbsolute, resolve } from "node:path";

import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

import type { ApprovalMode, ApprovalsConfig } from "../../contracts/approvals";
import { decide, floorVerdict, riskClass } from "./approvals";

export interface ApprovalAuditEntry {
  readonly sessionId: string;
  readonly tool: string;
  readonly decision: "allowed" | "denied";
  readonly decidedBy: "user" | "rule" | "automatic";
  readonly reason?: string;
}

export interface ApprovalLabels {
  readonly title: (tool: string, summary: string, reason: string) => string;
  readonly once: string;
  readonly alwaysTool: string;
  readonly alwaysCommand: string;
  readonly deny: string;
  readonly denied: string;
  readonly noAnswer: string;
  readonly nobody: string;
}

export interface ApprovalsExtensionDeps {
  readonly mode: (sessionId: string) => ApprovalMode;
  readonly config: () => ApprovalsConfig;
  readonly jarvisDir: string;
  readonly looksLikeSecret: (text: string) => boolean;
  readonly labels: () => ApprovalLabels;
  /** Délai d'une demande ; au-delà, refus. */
  readonly timeoutMs: number;
  readonly audit?: (entry: ApprovalAuditEntry) => void;
}

function summarize(toolName: string, input: unknown, cwd: string): string {
  if (typeof input !== "object" || input === null) return toolName;
  const record = input as Record<string, unknown>;
  if (typeof record.command === "string") return `${record.command}\n(${cwd})`;
  const path = record.path ?? record.file_path;
  if (typeof path === "string") return path;
  const text = JSON.stringify(input);
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}

export function createApprovalsExtension(deps: ApprovalsExtensionDeps): ExtensionFactory {
  const grants = new Map<string, { tools: Set<string>; commands: Set<string> }>();
  const written = new Map<string, Set<string>>();
  const grantsOf = (sessionId: string) => {
    let entry = grants.get(sessionId);
    if (!entry) {
      entry = { tools: new Set(), commands: new Set() };
      grants.set(sessionId, entry);
    }
    return entry;
  };

  return (pi) => {
    pi.on("tool_call", async (event, ctx) => {
      const sessionId = ctx.sessionManager.getSessionId();
      const toolName = event.toolName;
      const input: unknown = event.input;
      const files = written.get(sessionId) ?? new Set<string>();
      const decision = decide({
        toolName,
        input,
        mode: deps.mode(sessionId),
        config: deps.config(),
        floor: floorVerdict(toolName, input, {
          jarvisDir: deps.jarvisDir,
          cwd: ctx.cwd,
          writtenFiles: files,
          looksLikeSecret: deps.looksLikeSecret,
        }),
        granted: grantsOf(sessionId),
      });
      const audit = (entry: Omit<ApprovalAuditEntry, "sessionId" | "tool">) =>
        deps.audit?.({ sessionId, tool: toolName, ...entry });
      const remember = () => {
        // A file the agent writes may be executed later in the session: a human decides then.
        if (riskClass(toolName) !== "write" || typeof input !== "object" || input === null) return;
        const record = input as Record<string, unknown>;
        const path = record.path ?? record.file_path;
        if (typeof path !== "string") return;
        files.add(isAbsolute(path) ? path : resolve(ctx.cwd, path));
        written.set(sessionId, files);
      };

      if (decision.kind === "allow") {
        if (riskClass(toolName) !== "read") {
          audit({ decision: "allowed", decidedBy: decision.by === "rule" ? "rule" : "automatic" });
        }
        remember();
        return undefined;
      }
      if (decision.kind === "deny") {
        audit({ decision: "denied", decidedBy: "rule", reason: decision.reason });
        return { block: true, reason: decision.reason };
      }

      const labels = deps.labels();
      if (!ctx.hasUI) {
        audit({ decision: "denied", decidedBy: "rule", reason: labels.nobody });
        return { block: true, reason: labels.nobody };
      }
      const command =
        typeof (input as { command?: unknown } | null)?.command === "string"
          ? (input as { command: string }).command.trim()
          : undefined;
      const options = [
        labels.once,
        ...(decision.floor ? [] : [labels.alwaysTool]),
        ...(decision.floor || command === undefined ? [] : [labels.alwaysCommand]),
        labels.deny,
      ];
      const answer = await ctx.ui.select(
        labels.title(toolName, summarize(toolName, input, ctx.cwd), decision.reason),
        options,
        { timeout: deps.timeoutMs },
      );
      if (answer === undefined || answer === labels.deny) {
        const reason = answer === undefined ? labels.noAnswer : labels.denied;
        audit({ decision: "denied", decidedBy: "user", reason });
        return { block: true, reason };
      }
      if (answer === labels.alwaysTool) grantsOf(sessionId).tools.add(toolName);
      if (answer === labels.alwaysCommand && command) grantsOf(sessionId).commands.add(command);
      audit({ decision: "allowed", decidedBy: "user", reason: answer });
      remember();
      return undefined;
    });
  };
}
