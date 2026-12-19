/**
 * Applique l'assistant actif à la session Pi (décision D25, issue #92).
 *
 * L'assistant actif est une entrée de la session (`jarvis-assistant`) : il suit la branche, survit
 * à la réouverture et à la compaction, et se lit dans le transcript. Tant qu'il est actif :
 * - sa fiche métier s'ajoute au prompt système de chaque tour ;
 * - sa liste d'outils restreint les outils proposés au modèle, et tout autre appel est refusé ;
 * - son modèle et son niveau de raisonnement sont choisis à l'activation, si l'agence les permet ;
 * - son nom reste affiché dans la discussion (statut « Assistant : … »).
 * La fiche technique ne peut que restreindre : elle n'ajoute aucun outil ni aucun droit.
 */
import type {
  ExtensionAPI,
  ExtensionContext,
  ExtensionFactory,
} from "@earendil-works/pi-coding-agent";

import type { AssistantDefinition } from "../../contracts/assistants";
import type { MainMessageKey } from "../i18n/main-messages";
import { assistantInstructions, findAssistant, frenchText } from "./assistants";

export const ASSISTANT_ENTRY = "jarvis-assistant";
const STATUS_KEY = "assistant";
const OFF = new Set(["off", "aucun", "none", "jarvis", "stop"]);

interface AssistantEntryData {
  readonly id: string | null;
  readonly version?: number;
}

export interface AssistantsExtensionDeps {
  readonly assistants: () => readonly AssistantDefinition[];
  readonly isModelAllowed: (provider: string, modelId: string) => boolean;
  readonly t: (key: MainMessageKey, params?: Record<string, string | number>) => string;
  /** Nom affiché dans la langue de l'interface. */
  readonly displayName: (assistant: AssistantDefinition) => string;
  readonly onChanged?: (sessionId: string, assistant: AssistantDefinition | undefined) => void;
}

/** Identifiant de l'assistant actif sur la branche courante, ou undefined. */
export function activeAssistantId(
  entries: readonly {
    readonly type: string;
    readonly customType?: string;
    readonly data?: unknown;
  }[],
): string | undefined {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry?.type !== "custom" || entry.customType !== ASSISTANT_ENTRY) continue;
    const id = (entry.data as AssistantEntryData | undefined)?.id;
    return typeof id === "string" ? id : undefined;
  }
  return undefined;
}

export function createAssistantsExtension(deps: AssistantsExtensionDeps): ExtensionFactory {
  return (pi) => {
    // Outils actifs avant la restriction, rendus quand l'assistant s'en va.
    let baseline: string[] | undefined;

    const active = (ctx: ExtensionContext): AssistantDefinition | undefined => {
      const id = activeAssistantId(ctx.sessionManager.getBranch());
      return id ? deps.assistants().find((assistant) => assistant.id === id) : undefined;
    };

    const applyTools = (assistant: AssistantDefinition | undefined) => {
      const allowed = assistant?.technical.tools;
      if (allowed) {
        baseline ??= pi.getActiveTools();
        pi.setActiveTools(baseline.filter((tool) => allowed.includes(tool)));
      } else if (baseline) {
        pi.setActiveTools(baseline);
        baseline = undefined;
      }
    };

    const showStatus = (ctx: ExtensionContext, assistant: AssistantDefinition | undefined) => {
      ctx.ui.setStatus(
        STATUS_KEY,
        assistant ? deps.t("assistants.status", { name: deps.displayName(assistant) }) : undefined,
      );
    };

    const refresh = (ctx: ExtensionContext) => {
      const assistant = active(ctx);
      applyTools(assistant);
      showStatus(ctx, assistant);
      return assistant;
    };

    pi.on("session_start", (_event, ctx) => {
      baseline = undefined;
      refresh(ctx);
    });

    pi.on("before_agent_start", (event, ctx) => {
      // Relu à chaque tour : une fiche modifiée s'applique au message suivant.
      const assistant = refresh(ctx);
      if (!assistant) return undefined;
      return { systemPrompt: `${event.systemPrompt}\n\n${assistantInstructions(assistant)}` };
    });

    pi.on("tool_call", (event, ctx) => {
      const allowed = active(ctx)?.technical.tools;
      if (!allowed || allowed.includes(event.toolName)) return undefined;
      return {
        block: true,
        reason: deps.t("assistants.toolRefused", { tool: event.toolName }),
      };
    });

    pi.registerCommand("assistant", {
      description: deps.t("assistants.command.description"),
      getArgumentCompletions: (prefix) => {
        const wanted = prefix.trim().toLowerCase();
        const items = deps
          .assistants()
          .filter((assistant) => assistant.id.startsWith(wanted))
          .map((assistant) => ({
            value: assistant.id,
            label: deps.displayName(assistant),
            description: frenchText(assistant.business.reason),
          }));
        return items.length > 0 ? items : null;
      },
      handler: async (args, ctx) => {
        const query = args.trim();
        const assistants = deps.assistants();
        if (!query) {
          const current = active(ctx);
          ctx.ui.notify(
            [
              current
                ? deps.t("assistants.current", { name: deps.displayName(current) })
                : deps.t("assistants.none"),
              ...assistants.map(
                (assistant) =>
                  `• ${deps.displayName(assistant)} (/assistant ${assistant.id}) — ${frenchText(assistant.business.reason)}`,
              ),
            ].join("\n"),
            "info",
          );
          return;
        }
        if (OFF.has(query.toLowerCase())) {
          pi.appendEntry<AssistantEntryData>(ASSISTANT_ENTRY, { id: null });
          refresh(ctx);
          deps.onChanged?.(ctx.sessionManager.getSessionId(), undefined);
          ctx.ui.notify(deps.t("assistants.deactivated"), "info");
          return;
        }
        const assistant = findAssistant(assistants, query);
        if (!assistant) {
          ctx.ui.notify(deps.t("assistants.unknown", { name: query }), "warning");
          return;
        }
        pi.appendEntry<AssistantEntryData>(ASSISTANT_ENTRY, {
          id: assistant.id,
          version: assistant.version,
        });
        refresh(ctx);
        const notes = [deps.t("assistants.activated", { name: deps.displayName(assistant) })];
        const modelNote = await applyModel(pi, ctx, assistant, deps);
        if (modelNote) notes.push(modelNote);
        if (assistant.technical.thinking) pi.setThinkingLevel(assistant.technical.thinking);
        deps.onChanged?.(ctx.sessionManager.getSessionId(), assistant);
        ctx.ui.notify(notes.join("\n"), "info");
      },
    });
  };
}

async function applyModel(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  assistant: AssistantDefinition,
  deps: AssistantsExtensionDeps,
): Promise<string | undefined> {
  const wanted = assistant.technical.model;
  if (!wanted) return undefined;
  const slash = wanted.indexOf("/");
  const provider = wanted.slice(0, slash);
  const modelId = wanted.slice(slash + 1);
  const model = ctx.modelRegistry.find(provider, modelId);
  if (!model || !deps.isModelAllowed(provider, modelId)) {
    return deps.t("assistants.modelUnavailable", { model: wanted });
  }
  if (ctx.model?.provider === provider && ctx.model.id === modelId) return undefined;
  return (await pi.setModel(model))
    ? deps.t("assistants.modelSet", { model: wanted })
    : deps.t("assistants.modelUnavailable", { model: wanted });
}
