/**
 * Restrictions de la fiche technique d'un assistant (issue #99) : dossiers d'écriture, hôtes
 * joignables et budget. Elles ne font que restreindre ce que la discussion permet déjà :
 * - un dossier ne compte que s'il est à l'intérieur d'un dossier que la discussion accorde ;
 * - un hôte listé reste soumis à la passerelle réseau et à la politique de l'utilisateur ;
 * - un plafond atteint arrête le tour.
 * Ce module ne fait que calculer ; les extensions appliquent.
 */
import { homedir } from "node:os";
import { isAbsolute, join, normalize, resolve, sep } from "node:path";

import type { AssistantBudget, AssistantDefinition } from "../../contracts/assistants";
import { riskClass } from "./approvals";

/** Ce que l'assistant restreint, résolu pour une discussion. */
export interface AssistantRestriction {
  readonly assistantId: string;
  /** Dossiers où il peut écrire (absolus), ou undefined : ceux de la discussion. */
  readonly folders?: readonly string[];
  /** Hôtes joignables, ou undefined : ceux de la discussion. */
  readonly network?: readonly string[];
}

function within(path: string, root: string): boolean {
  const normalizedRoot = normalize(root).replace(new RegExp(`\\${sep}+$`), "");
  return path === normalizedRoot || path.startsWith(normalizedRoot + sep);
}

/** Un chemin d'outil ou de fiche, absolu : relatif au dossier de la discussion, `~/` pour $HOME. */
export function absolutePath(path: string, cwd: string, home = homedir()): string {
  if (path === "~") return normalize(home);
  if (path.startsWith("~/")) return normalize(join(home, path.slice(2)));
  return isAbsolute(path) ? normalize(path) : resolve(cwd, path);
}

/**
 * Les dossiers de l'assistant qui sont à l'intérieur d'un dossier accordé à la discussion (son
 * dossier et ceux ouverts en écriture). Les autres sont ignorés : l'assistant n'en ajoute jamais.
 */
export function assistantFolders(
  folders: readonly string[],
  context: { readonly cwd: string; readonly granted: readonly string[]; readonly home?: string },
): string[] {
  const roots = [context.cwd, ...context.granted].map((root) =>
    absolutePath(root, context.cwd, context.home),
  );
  return [
    ...new Set(
      folders
        .map((folder) => absolutePath(folder, context.cwd, context.home))
        .filter((folder) => roots.some((root) => within(folder, root))),
    ),
  ];
}

export function restrictionOf(
  assistant: AssistantDefinition,
  context: { readonly cwd: string; readonly granted: readonly string[]; readonly home?: string },
): AssistantRestriction | undefined {
  const { folders, network } = assistant.technical;
  if (!folders && !network) return undefined;
  return {
    assistantId: assistant.id,
    ...(folders ? { folders: assistantFolders(folders, context) } : {}),
    ...(network ? { network } : {}),
  };
}

/** Le chemin est-il dans un des dossiers ? */
export function insideFolders(path: string, folders: readonly string[]): boolean {
  return folders.some((folder) => within(path, folder));
}

/** L'hôte est-il listé ? `*.exemple.fr` couvre ses sous-domaines, pas `exemple.fr` lui-même. */
export function hostAllowed(host: string, patterns: readonly string[]): boolean {
  const wanted = host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  return patterns.some((pattern) =>
    pattern.startsWith("*.") ? wanted.endsWith(pattern.slice(1)) : wanted === pattern,
  );
}

/** Chemins visés par un appel d'outil (write, edit, outils bureautiques…). */
export function toolPaths(input: unknown): string[] {
  if (typeof input !== "object" || input === null) return [];
  const record = input as Record<string, unknown>;
  return ["path", "file_path", "filePath", "output", "destination"]
    .map((key) => record[key])
    .filter((value): value is string => typeof value === "string" && value.trim() !== "");
}

/**
 * Outils d'écriture sans chemin qui agissent sur le document déjà ouvert (par un appel vérifié) :
 * l'export se fait à côté de lui.
 */
const CONTINUED_TOOLS = new Set(["office_run", "office_export", "drawio_export"]);

export type ToolVerdict =
  | { readonly kind: "folder"; readonly path: string }
  | { readonly kind: "host"; readonly host: string }
  | { readonly kind: "unconfinable" };

/**
 * Un appel d'outil sort-il des limites de l'assistant ? `bash` est confiné par le bac à sable et
 * les clics du navigateur par le navigateur lui-même ; tout outil qu'on ne peut pas tenir à ces
 * limites (commande hors bac à sable, fil enfant, tâche planifiée…) est refusé.
 */
export function checkToolCall(
  toolName: string,
  input: unknown,
  restriction: AssistantRestriction | undefined,
  context: { readonly cwd: string; readonly home?: string },
): ToolVerdict | undefined {
  if (!restriction || toolName === "bash") return undefined;
  const risk = riskClass(toolName);
  if (risk === "exec") return { kind: "unconfinable" };
  if (restriction.folders && risk === "write") {
    const paths = toolPaths(input);
    if (paths.length === 0 && !CONTINUED_TOOLS.has(toolName)) return { kind: "unconfinable" };
    for (const path of paths) {
      if (!insideFolders(absolutePath(path, context.cwd, context.home), restriction.folders)) {
        return { kind: "folder", path };
      }
    }
  }
  if (restriction.network && risk === "network") {
    const url = (input as { url?: unknown } | null)?.url;
    if (typeof url === "string") {
      let host: string;
      try {
        host = new URL(url.includes("://") ? url : `https://${url}`).hostname;
      } catch {
        return undefined; // L'outil refusera lui-même l'adresse.
      }
      if (!hostAllowed(host, restriction.network)) return { kind: "host", host };
    } else if (!toolName.startsWith("browser_")) {
      return { kind: "unconfinable" };
    }
  }
  return undefined;
}

export interface Spend {
  readonly tokens: number;
  readonly cost: number;
}

export const NO_SPEND: Spend = { tokens: 0, cost: 0 };

/** Jetons et coût d'un message de l'assistant, s'il en porte. */
export function spendOf(message: unknown): Spend {
  const usage = (message as { role?: unknown; usage?: unknown } | null)?.usage as
    { totalTokens?: unknown; cost?: { total?: unknown } } | undefined;
  if ((message as { role?: unknown } | null)?.role !== "assistant" || !usage) return NO_SPEND;
  const tokens = typeof usage.totalTokens === "number" ? usage.totalTokens : 0;
  const cost = typeof usage.cost?.total === "number" ? usage.cost.total : 0;
  return { tokens, cost };
}

export function addSpend(a: Spend, b: Spend): Spend {
  return { tokens: a.tokens + b.tokens, cost: a.cost + b.cost };
}

/**
 * Dépense de la discussion depuis la dernière activation de l'assistant, sur la branche courante.
 * `marker` reconnaît l'entrée d'activation de cet assistant.
 */
export function spendSinceActivation(
  entries: readonly {
    readonly type: string;
    readonly message?: unknown;
  }[],
  isActivation: (entry: unknown) => boolean,
): Spend {
  let spend = NO_SPEND;
  for (const entry of entries) {
    if (isActivation(entry)) spend = NO_SPEND;
    else if (entry.type === "message") spend = addSpend(spend, spendOf(entry.message));
  }
  return spend;
}

export type BudgetLimit = keyof AssistantBudget;

/** Le premier plafond atteint, s'il y en a un. */
export function budgetReached(
  budget: AssistantBudget | undefined,
  turn: Spend,
  conversation: Spend,
): { readonly limit: BudgetLimit; readonly value: number } | undefined {
  if (!budget) return undefined;
  if (budget.turnTokens !== undefined && turn.tokens >= budget.turnTokens) {
    return { limit: "turnTokens", value: budget.turnTokens };
  }
  if (budget.turnCost !== undefined && turn.cost >= budget.turnCost) {
    return { limit: "turnCost", value: budget.turnCost };
  }
  if (budget.conversationCost !== undefined && conversation.cost >= budget.conversationCost) {
    return { limit: "conversationCost", value: budget.conversationCost };
  }
  return undefined;
}
