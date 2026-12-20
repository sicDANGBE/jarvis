/**
 * Entretien guidé de l'atelier d'assistants (A3, issue #94).
 *
 * `/atelier` ouvre l'entretien dans la discussion : Jarvis pose les questions de la fiche métier
 * une à une, en langage courant, propose les outils et le jeu d'essai, puis enregistre un
 * **brouillon** par l'outil `draft_assistant`. Le brouillon n'est pas en service : l'utilisateur
 * le relit, l'essaie et l'enregistre dans Réglages › Assistants.
 */
import type { AssistantDefinition } from "../../contracts/assistants";
import { MAX_TRIALS, serializeAssistant } from "./assistants";

export const ATELIER_ENTRY = "jarvis-assistant-atelier";
export const DRAFT_TOOL = "draft_assistant";

export interface AtelierEntryData {
  /** Entretien en cours. */
  readonly open: boolean;
  /** Identifiant de l'assistant à améliorer, s'il existe déjà. */
  readonly base?: string;
}

/** L'état de l'entretien sur la branche courante. */
export function atelierState(
  entries: readonly {
    readonly type: string;
    readonly customType?: string;
    readonly data?: unknown;
  }[],
): AtelierEntryData | undefined {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry?.type !== "custom" || entry.customType !== ATELIER_ENTRY) continue;
    const data = entry.data as AtelierEntryData | undefined;
    return data?.open ? data : undefined;
  }
  return undefined;
}

/** Les consignes de l'entretien, ajoutées au prompt système tant qu'il est ouvert. */
export function atelierInstructions(
  tools: readonly { readonly name: string; readonly description: string }[],
  base: AssistantDefinition | undefined,
): string {
  return [
    "# Atelier d'assistants : entretien guidé",
    base
      ? `L'utilisateur veut améliorer l'assistant « ${base.id} ». Sa définition actuelle est ci-dessous ; demande ce qui ne va pas ou ce qui manque, puis propose les changements.`
      : "L'utilisateur veut créer un assistant : une capacité métier que Jarvis active seulement au besoin.",
    "Conduis un entretien en français courant, sans jargon technique, avec UNE question à la fois, et propose une réponse type quand c'est utile. Couvre, dans cet ordre :",
    "1. la raison d'être de l'assistant (en une phrase : à quoi il sert pour l'agence) et son nom ;",
    "2. les tâches typiques et des exemples de demandes réelles ;",
    "3. ce qu'il ne doit pas faire (hors périmètre) et les précautions à prendre ;",
    "4. la forme des livrables, le ton, et à quoi l'on voit que le travail est réussi ;",
    "5. les outils : propose ceux de la liste ci-dessous qui sont nécessaires, en expliquant chacun en une phrase, et laisse l'utilisateur choisir ; moins il y en a, plus l'assistant est sûr ;",
    `6. un jeu d'essai : propose 3 à ${MAX_TRIALS} demandes types avec, pour chacune, ce qu'une bonne réponse doit faire ; l'utilisateur les ajuste.`,
    `Résume ensuite les deux fiches en langage courant et demande confirmation. Après l'accord de l'utilisateur seulement, appelle l'outil ${DRAFT_TOOL} avec la définition complète. Si l'outil signale une erreur, corrige la définition et rappelle-le. Le brouillon s'ouvre ensuite dans Réglages › Assistants, où l'utilisateur le relit, l'essaie et l'enregistre.`,
    "Ne mets jamais de secret (mot de passe, clé, jeton) dans un assistant ; un secret s'écrit {{secret:nom}}.",
    "Format de la définition (JSON) :",
    "{ id: minuscules, chiffres et tirets ; name: { fr, en? } ; icon?: un émoji ; business: { reason: { fr, en? } (une phrase) ; mission ; whenToCall: [3 à 6 cas] ; outOfScope: [] ; instructions: consignes détaillées, à la deuxième personne ; deliverables: [] ; tone? ; successCriteria: [] ; trials: [{ request, expected }] } ; technical: { thinking?: off|minimal|low|medium|high ; tools?: [noms d'outils] ; folders?: [dossiers où il écrit, relatifs au dossier de la discussion] ; network?: [hôtes joignables, exemple.fr ou *.exemple.fr] ; budget?: { turnTokens?, turnCost?, conversationCost? } } }",
    "Outils disponibles dans cette discussion :",
    ...tools.map((tool) => `- ${tool.name} : ${firstSentence(tool.description)}`),
    ...(base ? ["Définition actuelle :", serializeAssistant(base)] : []),
  ].join("\n");
}

function firstSentence(text: string): string {
  const sentence = /^[^.!?\n]{1,200}[.!?]?/.exec(text.trim())?.[0];
  return sentence ?? text.slice(0, 200);
}
