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
import { prepareRepair, repairRequest, type PreparedRepair } from "./watch-repairs";
import { destinationHosts, type ReviewInput, type ReviewResult } from "./reviewer";

/** Après autant de refus du relecteur dans un tour, il est suspendu pour ce tour (#54). */
const REVIEWER_BREAKER = 5;

export interface ApprovalAuditEntry {
  readonly sessionId: string;
  readonly tool: string;
  readonly decision: "allowed" | "denied";
  readonly decidedBy: "user" | "rule" | "automatic" | "reviewer";
  readonly reason?: string;
  /** Verdict du relecteur en mode observation : journalisé, sans effet. */
  readonly observed?: boolean;
}

/** Le relecteur du mode « Approbation automatique » (issue #54). */
export interface ApprovalReviewer {
  readonly observe: boolean;
  readonly review: (
    input: ReviewInput,
    model: { readonly provider: string; readonly modelId: string } | undefined,
  ) => Promise<ReviewResult>;
}

export interface ApprovalLabels {
  readonly title: (tool: string, summary: string, reason: string) => string;
  readonly once: string;
  /** Instead of `once` for a repair approved in advance: it may run several times. */
  readonly duringWatch: string;
  readonly alwaysTool: string;
  readonly alwaysCommand: string;
  readonly deny: string;
  readonly denied: string;
  readonly noAnswer: string;
  readonly nobody: string;
  readonly reviewerUnsure: (reason: string) => string;
  readonly reviewerFailed: string;
  readonly reviewerDenied: (reason: string) => string;
  readonly reviewerAllowed: (reason: string) => string;
  readonly allowAnyway: string;
  readonly reviewerBlocked: string;
  readonly reviewerSuspended: string;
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
  /** Absent ou désactivé : le mode automatique demande à l'utilisateur. */
  readonly reviewer?: () => ApprovalReviewer | undefined;
  readonly looksLikeSecretArgs?: (text: string) => boolean;
  /** Faux : l'agence interdit les commandes hors du bac à sable (issue #79). */
  readonly hostCommands?: () => boolean;
  /** Les dossiers ouverts en écriture (Réglages › Application). */
  readonly writableFolders?: () => readonly string[];
  /** Repairs the user approves in advance for a watch (`watch-repairs.ts`). */
  readonly watchRepairs?: {
    readonly approve: (toolCallId: string, repair: PreparedRepair) => void;
    readonly use: (
      sessionId: string,
      tool: string,
      command: string,
      cwd: string,
    ) => Promise<boolean>;
    /** What the user reads before approving; throws when the watch itself is invalid. */
    readonly summary: (repair: PreparedRepair, input: unknown) => string;
  };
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

  /** Refus consécutifs du relecteur dans le tour, par discussion. */
  const denials = new Map<string, number>();
  /** L'agent a lu du contenu extérieur dans la discussion. */
  const readOutside = new Set<string>();

  return (pi) => {
    pi.on("agent_start", (_event, ctx) => {
      denials.delete(ctx.sessionManager.getSessionId());
    });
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
          ...(deps.hostCommands ? { hostCommands: deps.hostCommands() } : {}),
          ...(deps.writableFolders ? { writableFolders: deps.writableFolders() } : {}),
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
        if (riskClass(toolName) !== "write" && riskClass(toolName) !== "exec") {
          readOutside.add(sessionId);
        }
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
      const command =
        typeof (input as { command?: unknown } | null)?.command === "string"
          ? (input as { command: string }).command.trim()
          : undefined;

      if (
        command !== undefined &&
        (await deps.watchRepairs?.use(sessionId, toolName, command, ctx.cwd))
      ) {
        audit({ decision: "allowed", decidedBy: "rule", reason: "watch-repair" });
        return undefined;
      }
      const repairAsked = toolName === "start_watch" ? repairRequest(input) : undefined;
      let repair: { readonly prepared: PreparedRepair; readonly summary: string } | undefined;
      if (repairAsked && deps.watchRepairs) {
        try {
          const prepared = await prepareRepair(repairAsked, ctx.cwd);
          repair = { prepared, summary: deps.watchRepairs.summary(prepared, input) };
        } catch (error) {
          // A mistake of the agent: told to it, without disturbing the user.
          return { block: true, reason: error instanceof Error ? error.message : String(error) };
        }
      }

      // Approbation automatique (#54) : jamais pour une règle plancher ; seulement une demande
      // d'accord que le relecteur peut transformer en autorisation.
      let reviewNote: string | undefined;
      let reviewerDenied: string | undefined;
      const reviewer =
        deps.mode(sessionId) === "auto" && !decision.floor ? deps.reviewer?.() : undefined;
      if (reviewer && (denials.get(sessionId) ?? 0) < REVIEWER_BREAKER) {
        const userMessages = ctx.sessionManager
          .getBranch()
          .flatMap((entry) => {
            if (entry.type !== "message" || entry.message.role !== "user") return [];
            const content = entry.message.content;
            const text =
              typeof content === "string"
                ? content
                : content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
            return text ? [text.slice(0, 2000)] : [];
          })
          .slice(-10);
        const hosts = destinationHosts(input);
        const said = userMessages.join("\n").toLowerCase();
        const argsText = JSON.stringify(input ?? "");
        const result = await reviewer.review(
          {
            folders: [ctx.cwd],
            userMessages,
            toolName,
            args: input,
            facts: {
              readExternalContent: readOutside.has(sessionId),
              targetCreatedByAgent: [...files].some((file) => argsText.includes(file)),
              destinationCitedByUser:
                hosts.length === 0 ? undefined : hosts.every((host) => said.includes(host)),
              secretInvolved:
                argsText.includes("{{secret:") || (deps.looksLikeSecretArgs?.(argsText) ?? false),
            },
          },
          ctx.model ? { provider: ctx.model.provider, modelId: ctx.model.id } : undefined,
        );
        if (reviewer.observe) {
          audit({
            decision: result.verdict === "allow" ? "allowed" : "denied",
            decidedBy: "reviewer",
            reason: `${result.verdict}: ${result.reason}`,
            observed: true,
          });
        } else if (result.verdict === "allow") {
          denials.delete(sessionId);
          audit({ decision: "allowed", decidedBy: "reviewer", reason: result.reason });
          if (ctx.hasUI) ctx.ui.notify(labels.reviewerAllowed(result.reason), "info");
          remember();
          return undefined;
        } else if (result.verdict === "deny") {
          const count = (denials.get(sessionId) ?? 0) + 1;
          denials.set(sessionId, count);
          audit({ decision: "denied", decidedBy: "reviewer", reason: result.reason });
          reviewerDenied = result.reason;
          if (count >= REVIEWER_BREAKER && ctx.hasUI) {
            ctx.ui.notify(labels.reviewerSuspended, "warning");
          }
        } else {
          reviewNote = result.failed ? labels.reviewerFailed : labels.reviewerUnsure(result.reason);
        }
      }

      if (reviewerDenied !== undefined) {
        // L'agent ne reçoit qu'un message neutre : le relecteur ne doit pas devenir un oracle.
        if (!ctx.hasUI) return { block: true, reason: labels.reviewerBlocked };
        const answer = await ctx.ui.select(
          labels.title(
            toolName,
            summarize(toolName, input, ctx.cwd),
            labels.reviewerDenied(reviewerDenied),
          ),
          [labels.allowAnyway, labels.deny],
          { timeout: deps.timeoutMs },
        );
        if (answer !== labels.allowAnyway) return { block: true, reason: labels.reviewerBlocked };
        audit({ decision: "allowed", decidedBy: "user", reason: labels.allowAnyway });
        remember();
        return undefined;
      }

      if (!ctx.hasUI) {
        audit({ decision: "denied", decidedBy: "rule", reason: labels.nobody });
        return { block: true, reason: labels.nobody };
      }
      const options = [
        repair ? labels.duringWatch : labels.once,
        ...(decision.floor ? [] : [labels.alwaysTool]),
        ...(decision.floor || command === undefined ? [] : [labels.alwaysCommand]),
        labels.deny,
      ];
      const answer = await ctx.ui.select(
        labels.title(
          toolName,
          repair?.summary ?? summarize(toolName, input, ctx.cwd),
          reviewNote ? `${decision.reason}\n${reviewNote}` : decision.reason,
        ),
        options,
        { timeout: deps.timeoutMs },
      );
      if (answer === undefined || answer === labels.deny) {
        const reason = answer === undefined ? labels.noAnswer : labels.denied;
        audit({ decision: "denied", decidedBy: "user", reason });
        return { block: true, reason };
      }
      if (repair) deps.watchRepairs?.approve(event.toolCallId, repair.prepared);
      if (answer === labels.alwaysTool) grantsOf(sessionId).tools.add(toolName);
      if (answer === labels.alwaysCommand && command) grantsOf(sessionId).commands.add(command);
      audit({ decision: "allowed", decidedBy: "user", reason: answer });
      remember();
      return undefined;
    });
  };
}
