/**
 * Applique l'assistant actif à la session Pi (décision D25, issue #92).
 *
 * L'assistant actif est une entrée de la session (`jarvis-assistant`) : il suit la branche, survit
 * à la réouverture et à la compaction, et se lit dans le transcript. Tant qu'il est actif :
 * - sa fiche métier s'ajoute au prompt système de chaque tour ;
 * - sa liste d'outils restreint les outils proposés au modèle, et tout autre appel est refusé ;
 * - son modèle et son niveau de raisonnement sont choisis à l'activation, si l'agence les permet ;
 * - son nom reste affiché dans la discussion (statut « Assistant : … »).
 * - ses dossiers, ses hôtes et son budget (issue #99) limitent ses outils et ses tours.
 * La fiche technique ne peut que restreindre : elle n'ajoute aucun outil ni aucun droit.
 */
import type {
  ExtensionAPI,
  ExtensionContext,
  ExtensionFactory,
} from "@earendil-works/pi-coding-agent";

import type { AssistantDefinition } from "../../contracts/assistants";
import type { MainMessageKey } from "../i18n/main-messages";
import type { RecognitionMode } from "./managed-settings";
import { ATELIER_ENTRY, atelierInstructions, atelierState, DRAFT_TOOL } from "./assistant-atelier";
import {
  addSpend,
  budgetReached,
  checkToolCall,
  hostAllowed,
  NO_SPEND,
  restrictionOf,
  spendOf,
  spendSinceActivation,
  type BudgetLimit,
  type Spend,
} from "./assistant-limits";
import { AssistantError, assistantInstructions, findAssistant, frenchText } from "./assistants";
import { MAX_SUBTASKS, MIN_SUBTASKS, parseTeamPlan, TEAM_TOOL, TeamError } from "./team";
import type { TeamPlan, TeamState } from "./team";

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
  /** Reconnaissance d'un assistant (A2) : le proposer, le lui confier, ou jamais. */
  readonly recognition: (assistantId: string) => RecognitionMode;
  /** Changement demandé par l'utilisateur ou accepté par lui : noté au journal. */
  readonly onChanged?: (sessionId: string, assistant: AssistantDefinition | undefined) => void;
  /** Assistant actif de la session, à chaque relecture (sélecteur du champ de saisie). */
  readonly onActive?: (sessionId: string, assistantId: string | undefined) => void;
  /** Enregistre le brouillon de l'entretien guidé (A3) ; lève AssistantError s'il est invalide. */
  readonly saveDraft?: (raw: unknown) => AssistantDefinition;
  /** Leçons acceptées du carnet de l'assistant (A5), ajoutées à ses consignes. */
  readonly notebook?: (assistantId: string) => string | undefined;
  /** Mode équipe (A7) : déroule le plan dans des fils enfants et rend l'état final. */
  readonly runTeam?: (
    ctx: ExtensionContext,
    plan: TeamPlan,
    run: {
      readonly key: string;
      readonly onProgress: (state: TeamState) => void;
      readonly signal?: AbortSignal;
    },
  ) => Promise<TeamState>;
  /** Texte de l'avancement de l'équipe, affiché dans la carte de l'outil. */
  readonly teamProgress?: (state: TeamState) => string;
  /** Résultat de l'équipe, lu par le modèle pour assembler la réponse. */
  readonly teamResult?: (state: TeamState) => string;
  /** Dossiers ouverts en écriture pour la discussion, en plus de son dossier (#99). */
  readonly grantedFolders?: () => readonly string[];
  /** Hôte refusé par l'assistant actif : la passerelle le note et avertit l'utilisateur. */
  readonly onNetworkRefused?: (host: string, assistant: AssistantDefinition) => void;
  /** Restreint les navigations du navigateur intégré pendant un de ses outils, ou lève la limite. */
  readonly limitBrowser?: (allows: ((url: string) => boolean) | undefined) => void;
  /** Assistant retenu par dossier (issue #44) : repris par les nouvelles discussions. */
  readonly projects?: {
    readonly get: (folder: string) => string | undefined;
    readonly set: (folder: string, assistantId: string | undefined) => void;
  };
}

/** Une entrée d'activation de cet assistant. */
function activationOf(assistantId: string) {
  return (entry: unknown) => {
    const candidate = entry as { type?: unknown; customType?: unknown; data?: unknown };
    return (
      candidate.type === "custom" &&
      candidate.customType === ASSISTANT_ENTRY &&
      (candidate.data as AssistantEntryData | undefined)?.id === assistantId
    );
  };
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

/** `@serveurs reste du message` : l'assistant visé et le message qui suit. */
export function parseAssistantMention(text: string): { name: string; rest: string } | undefined {
  const match = /^@(\S+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!match?.[1]) return undefined;
  return { name: match[1], rest: (match[2] ?? "").trim() };
}

/**
 * Catalogue court que le modèle voit quand aucun assistant n'est actif : identifiant, raison et
 * trois cas d'appel au plus, environ 50 jetons par assistant (divulgation progressive).
 */
export function recognitionCatalog(
  candidates: readonly AssistantDefinition[],
  displayName: (assistant: AssistantDefinition) => string,
  team = false,
): string {
  return [
    "# Assistants de Jarvis",
    `Des assistants métier peuvent prendre une demande en main. Si la demande de l'utilisateur correspond clairement à l'un d'eux, appelle l'outil ${PROPOSE_TOOL} avant de commencer le travail ; sinon, réponds toi-même. Ne propose jamais un assistant pour une simple question de culture générale.`,
    ...(team
      ? [
          `Si la demande touche clairement plusieurs de ces métiers (par exemple des chiffres à calculer puis un document à rédiger), appelle plutôt ${TEAM_TOOL} : une sous-tâche par assistant (${MIN_SUBTASKS} à ${MAX_SUBTASKS}), dans l'ordre où elles doivent se faire.`,
        ]
      : []),
    ...candidates.map((assistant) => {
      const cases = assistant.business.whenToCall.slice(0, 3).join(" ; ");
      return `- ${assistant.id} (${displayName(assistant)}) : ${frenchText(assistant.business.reason)} Pour : ${cases}.`;
    }),
  ].join("\n");
}

export const PROPOSE_TOOL = "propose_assistant";

/** Consignes quand l'utilisateur a demandé une équipe (`/equipe`) : tous les assistants. */
export function teamInstructions(
  assistants: readonly AssistantDefinition[],
  displayName: (assistant: AssistantDefinition) => string,
): string {
  return [
    "# Équipe d'assistants demandée",
    `L'utilisateur veut que sa demande soit traitée par une équipe d'assistants. Tu es le chef d'orchestre : découpe la demande en ${MIN_SUBTASKS} à ${MAX_SUBTASKS} sous-tâches, chacune confiée à l'assistant du métier concerné, dans l'ordre où elles doivent se faire, puis appelle ${TEAM_TOOL}. Ne fais pas le travail toi-même. Si la demande ne relève que d'un seul assistant ou d'aucun, dis-le simplement à l'utilisateur.`,
    ...assistants.map((assistant) => {
      const cases = assistant.business.whenToCall.slice(0, 3).join(" ; ");
      return `- ${assistant.id} (${displayName(assistant)}) : ${frenchText(assistant.business.reason)} Pour : ${cases}.`;
    }),
  ].join("\n");
}

export function createAssistantsExtension(deps: AssistantsExtensionDeps): ExtensionFactory {
  return (pi) => {
    // Outils actifs avant la restriction, rendus quand l'assistant s'en va.
    let baseline: string[] | undefined;
    // Assistants que l'utilisateur a refusés dans cette discussion : plus proposés.
    const declined = new Set<string>();
    // Mode équipe (A7) : demandé par `/equipe`, ou refusé une fois dans cette discussion.
    let teamRequested = false;
    let teamDeclined = false;

    // Les consignes de l'assistant, suivies de son carnet s'il en a un.
    const instructions = (assistant: AssistantDefinition) => {
      const notebook = deps.notebook?.(assistant.id);
      return notebook
        ? `${assistantInstructions(assistant)}\n\n${notebook}`
        : assistantInstructions(assistant);
    };

    const active = (ctx: ExtensionContext): AssistantDefinition | undefined => {
      const id = activeAssistantId(ctx.sessionManager.getBranch());
      return id ? deps.assistants().find((assistant) => assistant.id === id) : undefined;
    };

    const candidates = (): AssistantDefinition[] =>
      deps
        .assistants()
        .filter(
          (assistant) => deps.recognition(assistant.id) !== "never" && !declined.has(assistant.id),
        );

    // Budget (#99) : dépense du tour en cours et de la discussion avant ce tour.
    let turnSpend: Spend = NO_SPEND;
    let conversationBase: Spend = NO_SPEND;
    let stopped = false;

    const resetSpend = (ctx: ExtensionContext, assistant: AssistantDefinition | undefined) => {
      turnSpend = NO_SPEND;
      stopped = false;
      conversationBase = assistant
        ? spendSinceActivation(ctx.sessionManager.getBranch(), activationOf(assistant.id))
        : NO_SPEND;
    };

    const budgetText = (limit: BudgetLimit, value: number) =>
      deps.t(`assistants.budget.${limit}`, { value });

    // Entretien de l'atelier ouvert sur la branche courante (relu à chaque `refresh`).
    let atelierOpen = false;

    // L'équipe est offerte s'il y a au moins deux assistants à réunir.
    const teamOffered = () =>
      deps.runTeam !== undefined &&
      (teamRequested
        ? deps.assistants().length >= MIN_SUBTASKS
        : !teamDeclined && candidates().length >= MIN_SUBTASKS);

    const applyTools = (assistant: AssistantDefinition | undefined) => {
      const allowed = assistant?.technical.tools;
      if (allowed) {
        baseline ??= pi.getActiveTools();
        pi.setActiveTools(baseline.filter((tool) => allowed.includes(tool)));
        return;
      }
      if (baseline) {
        pi.setActiveTools(baseline);
        baseline = undefined;
      }
      // L'outil de proposition n'est offert que sans assistant actif, et s'il y a de quoi proposer ;
      // celui du brouillon, pendant l'entretien de l'atelier seulement.
      const wanted = new Map([
        [PROPOSE_TOOL, !assistant && !atelierOpen && candidates().length > 0],
        [DRAFT_TOOL, !assistant && atelierOpen && deps.saveDraft !== undefined],
        [TEAM_TOOL, !assistant && !atelierOpen && teamOffered()],
      ]);
      const current = pi.getActiveTools();
      const next = [
        ...current.filter((tool) => wanted.get(tool) !== false),
        ...[...wanted].filter(([tool, on]) => on && !current.includes(tool)).map(([tool]) => tool),
      ];
      if (next.length !== current.length || next.some((tool, i) => tool !== current[i])) {
        pi.setActiveTools(next);
      }
    };

    const refresh = (ctx: ExtensionContext) => {
      const assistant = active(ctx);
      atelierOpen = atelierState(ctx.sessionManager.getBranch()) !== undefined;
      applyTools(assistant);
      ctx.ui.setStatus(
        STATUS_KEY,
        assistant ? deps.t("assistants.status", { name: deps.displayName(assistant) }) : undefined,
      );
      deps.onActive?.(ctx.sessionManager.getSessionId(), assistant?.id);
      return assistant;
    };

    const activate = async (
      ctx: ExtensionContext,
      assistant: AssistantDefinition,
      notice: "assistants.activated" | "assistants.remembered" = "assistants.activated",
    ) => {
      pi.appendEntry<AssistantEntryData>(ASSISTANT_ENTRY, {
        id: assistant.id,
        version: assistant.version,
      });
      refresh(ctx);
      resetSpend(ctx, assistant);
      const notes = [deps.t(notice, { name: deps.displayName(assistant) })];
      const modelNote = await applyModel(pi, ctx, assistant, deps);
      if (modelNote) notes.push(modelNote);
      if (assistant.technical.thinking) pi.setThinkingLevel(assistant.technical.thinking);
      deps.onChanged?.(ctx.sessionManager.getSessionId(), assistant);
      ctx.ui.notify(notes.join("\n"), "info");
    };

    const deactivate = (ctx: ExtensionContext) => {
      pi.appendEntry<AssistantEntryData>(ASSISTANT_ENTRY, { id: null });
      refresh(ctx);
      deps.onChanged?.(ctx.sessionManager.getSessionId(), undefined);
      ctx.ui.notify(deps.t("assistants.deactivated"), "info");
    };

    pi.on("session_start", async (_event, ctx) => {
      baseline = undefined;
      declined.clear();
      teamRequested = false;
      teamDeclined = false;
      const branch = ctx.sessionManager.getBranch();
      const fresh =
        !branch.some((entry) => entry.type === "message") &&
        !branch.some((entry) => entry.type === "custom" && entry.customType === ASSISTANT_ENTRY);
      const rememberedId = fresh ? deps.projects?.get(ctx.cwd) : undefined;
      const remembered = rememberedId
        ? deps.assistants().find((assistant) => assistant.id === rememberedId)
        : undefined;
      if (remembered) await activate(ctx, remembered, "assistants.remembered");
      else refresh(ctx);
    });

    // `@serveurs …` en tête de message : l'assistant prend la main, le reste part comme message.
    pi.on("input", async (event, ctx) => {
      const mention = parseAssistantMention(event.text);
      const assistant = mention && findAssistant(deps.assistants(), mention.name);
      if (!mention || !assistant) {
        // Budget de la discussion épuisé : le message ne part pas.
        const current = active(ctx);
        const cap = current?.technical.budget?.conversationCost;
        if (current && cap !== undefined) {
          const spent = spendSinceActivation(
            ctx.sessionManager.getBranch(),
            activationOf(current.id),
          );
          if (spent.cost >= cap) {
            ctx.ui.notify(
              deps.t("assistants.budgetExhausted", {
                name: deps.displayName(current),
                limit: budgetText("conversationCost", cap),
              }),
              "warning",
            );
            return { action: "handled" };
          }
        }
        return { action: "continue" };
      }
      if (active(ctx)?.id !== assistant.id) await activate(ctx, assistant);
      if (!mention.rest) return { action: "handled" };
      return {
        action: "transform",
        text: mention.rest,
        ...(event.images ? { images: event.images } : {}),
      };
    });

    pi.on("before_agent_start", (event, ctx) => {
      // Relu à chaque tour : une fiche modifiée s'applique au message suivant.
      const assistant = refresh(ctx);
      if (assistant) {
        return { systemPrompt: `${event.systemPrompt}\n\n${instructions(assistant)}` };
      }
      const atelier = atelierState(ctx.sessionManager.getBranch());
      if (atelier && deps.saveDraft) {
        const base = atelier.base
          ? deps.assistants().find((candidate) => candidate.id === atelier.base)
          : undefined;
        const tools = pi
          .getAllTools()
          .filter((tool) => tool.name !== DRAFT_TOOL && tool.name !== PROPOSE_TOOL);
        return {
          systemPrompt: `${event.systemPrompt}\n\n${atelierInstructions(tools, base)}`,
        };
      }
      if (teamRequested && teamOffered()) {
        return {
          systemPrompt: `${event.systemPrompt}\n\n${teamInstructions(deps.assistants(), deps.displayName)}`,
        };
      }
      const offered = candidates();
      if (offered.length === 0) return undefined;
      return {
        systemPrompt: `${event.systemPrompt}\n\n${recognitionCatalog(offered, deps.displayName, teamOffered())}`,
      };
    });

    pi.on("agent_start", (_event, ctx) => {
      resetSpend(ctx, active(ctx));
    });

    // Chaque réponse du modèle compte ; le premier plafond atteint arrête le tour.
    pi.on("message_end", (event, ctx) => {
      const assistant = active(ctx);
      const budget = assistant?.technical.budget;
      if (!assistant || !budget || stopped) return;
      const spend = spendOf(event.message);
      if (spend.tokens === 0 && spend.cost === 0) return;
      turnSpend = addSpend(turnSpend, spend);
      const reached = budgetReached(budget, turnSpend, addSpend(conversationBase, turnSpend));
      if (!reached) return;
      stopped = true;
      ctx.abort();
      ctx.ui.notify(
        deps.t("assistants.budgetReached", {
          name: deps.displayName(assistant),
          limit: budgetText(reached.limit, reached.value),
        }),
        "warning",
      );
    });

    pi.on("tool_call", (event, ctx) => {
      const assistant = active(ctx);
      if (event.toolName.startsWith("browser_")) {
        const network = assistant?.technical.network;
        deps.limitBrowser?.(
          assistant && network
            ? (url) => {
                const host = new URL(url).hostname;
                if (hostAllowed(host, network)) return true;
                deps.onNetworkRefused?.(host, assistant);
                return false;
              }
            : undefined,
        );
      }
      if (!assistant) return undefined;
      const allowed = assistant.technical.tools;
      if (allowed && !allowed.includes(event.toolName)) {
        return { block: true, reason: deps.t("assistants.toolRefused", { tool: event.toolName }) };
      }
      if (stopped) {
        return {
          block: true,
          reason: deps.t("assistants.budgetStopped", { name: deps.displayName(assistant) }),
        };
      }
      const restriction = restrictionOf(assistant, {
        cwd: ctx.cwd,
        granted: deps.grantedFolders?.() ?? [],
      });
      const verdict = checkToolCall(event.toolName, event.input, restriction, { cwd: ctx.cwd });
      if (!verdict) return undefined;
      const name = deps.displayName(assistant);
      if (verdict.kind === "folder") {
        const folders = restriction?.folders ?? [];
        return {
          block: true,
          reason: deps.t("assistants.folderRefused", {
            name,
            path: verdict.path,
            folders: folders.length > 0 ? folders.join(", ") : deps.t("assistants.noFolder"),
          }),
        };
      }
      if (verdict.kind === "host") {
        deps.onNetworkRefused?.(verdict.host, assistant);
        return {
          block: true,
          reason: deps.t("assistants.networkRefused", {
            name,
            host: verdict.host,
            hosts: (restriction?.network ?? []).join(", ") || deps.t("assistants.noHost"),
          }),
        };
      }
      return {
        block: true,
        reason: deps.t("assistants.unconfinable", { name, tool: event.toolName }),
      };
    });

    // La limite du navigateur ne vaut que pendant l'outil : l'utilisateur navigue librement.
    pi.on("tool_result", (event) => {
      if (event.toolName.startsWith("browser_")) deps.limitBrowser?.(undefined);
      return undefined;
    });

    pi.registerTool({
      name: PROPOSE_TOOL,
      label: deps.t("tool.label.proposeAssistant"),
      description:
        "Hand the user's request to one of Jarvis's business assistants listed in the system prompt. Depending on the user's setting, the user is asked first or the assistant takes over directly. On success, continue the request following the instructions returned.",
      promptSnippet: `${PROPOSE_TOOL}: hand a request to the matching business assistant.`,
      parameters: {
        type: "object",
        properties: {
          assistant: { type: "string", description: "The assistant's id, from the catalog." },
          reason: {
            type: "string",
            description: "One short sentence, for the user, saying why this assistant fits.",
          },
        },
        required: ["assistant", "reason"],
      },
      async execute(_id, params, _signal, _onUpdate, ctx) {
        const raw = (typeof params === "object" && params !== null ? params : {}) as Record<
          string,
          unknown
        >;
        const text = (value: string) => ({ content: [{ type: "text" as const, text: value }] });
        const assistant = candidates().find((candidate) => candidate.id === raw.assistant);
        if (!assistant || active(ctx)) {
          return {
            ...text("No such assistant can be proposed now: answer yourself."),
            details: {},
          };
        }
        const name = deps.displayName(assistant);
        if (deps.recognition(assistant.id) === "propose") {
          const reason = typeof raw.reason === "string" ? raw.reason.slice(0, 300) : "";
          const accepted = await ctx.ui.confirm(
            deps.t("assistants.propose.title", { name }),
            [reason, deps.t("assistants.propose.detail")].filter(Boolean).join("\n\n"),
          );
          if (!accepted) {
            declined.add(assistant.id);
            applyTools(undefined);
            return {
              ...text(
                "The user prefers that you answer yourself. Continue as Jarvis and do not propose this assistant again in this conversation.",
              ),
              details: { accepted: false },
            };
          }
        }
        await activate(ctx, assistant);
        return {
          ...text(
            `The assistant ${name} is now active. Continue the user's request as this assistant, following these instructions:\n\n${instructions(assistant)}`,
          ),
          details: { accepted: true, assistant: assistant.id },
        };
      },
    });

    pi.registerTool({
      name: TEAM_TOOL,
      label: deps.t("tool.label.team"),
      description: `Hand a request that spans several business areas to a team of Jarvis's assistants. Each subtask runs in its own child thread under the assistant you name, with that assistant's tools only, in the order given; each one receives the reports of the previous ones. A final review, without tools, checks the whole and sends remarks back once. Returns every report and the review, from which you write the answer to the user.`,
      promptSnippet: `${TEAM_TOOL}: split a request across several business assistants, then review the result.`,
      parameters: {
        type: "object",
        properties: {
          request: {
            type: "string",
            description: "The user's request, restated in full so each assistant understands it.",
          },
          subtasks: {
            type: "array",
            minItems: MIN_SUBTASKS,
            maxItems: MAX_SUBTASKS,
            description: "The subtasks, in the order they must be done.",
            items: {
              type: "object",
              properties: {
                assistant: { type: "string", description: "The assistant's id." },
                task: {
                  type: "string",
                  description: "What this assistant must do, concrete and self-contained.",
                },
              },
              required: ["assistant", "task"],
            },
          },
        },
        required: ["request", "subtasks"],
      },
      async execute(toolCallId, params, signal, onUpdate, ctx) {
        const text = (value: string) => ({ content: [{ type: "text" as const, text: value }] });
        if (!deps.runTeam || active(ctx) || !teamOffered()) {
          return { ...text("No team can be formed now: answer yourself."), details: {} };
        }
        const explicit = teamRequested;
        const allowed = new Set(
          (explicit ? deps.assistants() : candidates()).map((assistant) => assistant.id),
        );
        let plan: TeamPlan;
        try {
          plan = parseTeamPlan(params, (id) => allowed.has(id));
        } catch (error) {
          if (!(error instanceof TeamError)) throw error;
          return {
            ...text(`The plan is invalid: ${error.message} Fix it and call ${TEAM_TOOL} again.`),
            details: { error: error.message },
          };
        }
        const name = (id: string) => {
          const assistant = deps.assistants().find((entry) => entry.id === id);
          return assistant ? deps.displayName(assistant) : id;
        };
        const ask =
          !explicit &&
          plan.subtasks.some((subtask) => deps.recognition(subtask.assistantId) === "propose");
        if (ask) {
          const accepted = await ctx.ui.confirm(
            deps.t("team.propose.title"),
            [
              ...plan.subtasks.map(
                (subtask, index) => `${index + 1}. ${name(subtask.assistantId)} — ${subtask.task}`,
              ),
              "",
              deps.t("team.propose.detail"),
            ].join("\n"),
          );
          if (!accepted) {
            teamDeclined = true;
            applyTools(undefined);
            return {
              ...text(
                "The user prefers no team. Continue as Jarvis and do not propose a team again in this conversation.",
              ),
              details: { accepted: false },
            };
          }
        }
        teamRequested = false;
        const progress = (state: TeamState) =>
          onUpdate?.({
            content: [{ type: "text", text: deps.teamProgress?.(state) ?? "" }],
            details: state,
          });
        const state = await deps.runTeam(ctx, plan, {
          key: toolCallId,
          onProgress: progress,
          ...(signal ? { signal } : {}),
        });
        return { ...text(deps.teamResult?.(state) ?? ""), details: state };
      },
    });

    pi.registerCommand("equipe", {
      description: deps.t("team.command.description"),
      handler: async (args, ctx) => {
        const request = args.trim();
        if (!deps.runTeam) return;
        if (!request) {
          ctx.ui.notify(deps.t("team.command.usage"), "warning");
          return;
        }
        // L'équipe est menée par Jarvis lui-même, pas par un assistant.
        if (active(ctx)) pi.appendEntry<AssistantEntryData>(ASSISTANT_ENTRY, { id: null });
        teamRequested = true;
        refresh(ctx);
        pi.sendUserMessage(deps.t("team.command.kickoff", { request }));
      },
    });

    pi.registerTool({
      name: DRAFT_TOOL,
      label: deps.t("tool.label.draftAssistant"),
      description:
        "Save the assistant designed in the guided interview as a draft, once the user has agreed to the summary. The draft is not in service: the user reviews, tries and saves it in Settings › Assistants.",
      promptSnippet: `${DRAFT_TOOL}: save the assistant designed in the interview as a draft.`,
      parameters: {
        type: "object",
        properties: {
          assistant: {
            type: "object",
            description:
              "The complete assistant definition, in the format given in the system prompt.",
          },
        },
        required: ["assistant"],
      },
      async execute(_id, params, _signal, _onUpdate, ctx) {
        const text = (value: string) => ({ content: [{ type: "text" as const, text: value }] });
        if (!deps.saveDraft || !atelierState(ctx.sessionManager.getBranch())) {
          return { ...text("No assistant interview is open."), details: {} };
        }
        const raw = (params as { assistant?: unknown } | null)?.assistant;
        try {
          const draft = deps.saveDraft(raw);
          pi.appendEntry(ATELIER_ENTRY, { open: false });
          refresh(ctx);
          ctx.ui.notify(
            deps.t("assistants.atelier.saved", { name: deps.displayName(draft) }),
            "info",
          );
          return {
            ...text(
              `Draft "${draft.id}" saved. Tell the user, in one or two sentences, that it waits in Settings › Assistants, where they can review it, try it on its test set and save it.`,
            ),
            details: { draft: draft.id },
          };
        } catch (error) {
          if (!(error instanceof AssistantError)) throw error;
          return {
            ...text(
              `The definition is invalid: ${error.message} Fix it and call ${DRAFT_TOOL} again.`,
            ),
            details: { error: error.message },
          };
        }
      },
    });

    pi.registerCommand("atelier", {
      description: deps.t("assistants.atelier.command.description"),
      getArgumentCompletions: (prefix) => {
        const wanted = prefix.trim().toLowerCase();
        const items = deps
          .assistants()
          .filter((assistant) => assistant.id.startsWith(wanted))
          .map((assistant) => ({ value: assistant.id, label: deps.displayName(assistant) }));
        return items.length > 0 ? items : null;
      },
      handler: async (args, ctx) => {
        if (!deps.saveDraft) return;
        const query = args.trim();
        const base = query ? findAssistant(deps.assistants(), query) : undefined;
        if (query && !base) {
          ctx.ui.notify(deps.t("assistants.unknown", { name: query }), "warning");
          return;
        }
        // L'entretien se fait avec Jarvis lui-même, pas avec un assistant.
        if (active(ctx)) {
          pi.appendEntry<AssistantEntryData>(ASSISTANT_ENTRY, { id: null });
        }
        pi.appendEntry(ATELIER_ENTRY, { open: true, ...(base ? { base: base.id } : {}) });
        refresh(ctx);
        pi.sendUserMessage(
          base
            ? deps.t("assistants.atelier.kickoffImprove", { name: deps.displayName(base) })
            : deps.t("assistants.atelier.kickoff"),
        );
      },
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
          deps.projects?.set(ctx.cwd, undefined);
          if (active(ctx)) deactivate(ctx);
          return;
        }
        const assistant = findAssistant(assistants, query);
        if (!assistant) {
          ctx.ui.notify(deps.t("assistants.unknown", { name: query }), "warning");
          return;
        }
        // The user's own choice is remembered for this folder (issue #44).
        deps.projects?.set(ctx.cwd, assistant.id);
        await activate(ctx, assistant);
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
