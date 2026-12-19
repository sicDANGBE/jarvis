/**
 * Assistants (décision D25, issue #92) : une capacité métier qui ne s'active qu'au besoin.
 *
 * Un assistant a une double configuration :
 * - une **fiche métier** : raison métier, mission, quand l'appeler, hors périmètre, instructions,
 *   livrables, ton, critères de réussite ;
 * - une **fiche technique** : modèle, raisonnement, outils. Elle ne peut que **restreindre** ce que
 *   la discussion permet déjà : un outil absent de la liste n'est ni proposé au modèle ni exécuté.
 *
 * Les assistants livrés avec Jarvis sont dans `resources/assistants`, ceux des paquets installés
 * dans le dossier que nomme leur clé `jarvis.assistants`, ceux de l'utilisateur dans
 * `<userData>/assistants`. Au même identifiant, un paquet remplace Jarvis et l'utilisateur remplace
 * les deux.
 * Ce module n'exécute rien : il lit et valide.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

import type {
  AssistantDefinition,
  AssistantSummary,
  AssistantThinking,
  AssistantTrialCase,
} from "../../contracts/assistants";
import { assistantThinkingLevels } from "../../contracts/assistants";
import type { LocalizedText } from "../../contracts/packages";

export class AssistantError extends Error {}

const ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const TOOL = /^[A-Za-z0-9_.:-]{1,64}$/;
const MODEL = /^[^/\s]{1,100}\/[^\s]{1,200}$/;
const MAX_FILE_BYTES = 64 * 1024;
const MAX_TEXT = 8000;
const MAX_ITEMS = 20;

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const TOP_KEYS = ["$schema", "id", "version", "name", "icon", "business", "technical"];
const BUSINESS_KEYS = [
  "reason",
  "mission",
  "whenToCall",
  "outOfScope",
  "instructions",
  "deliverables",
  "tone",
  "successCriteria",
  "trials",
];
const TRIAL_KEYS = ["request", "expected"];
export const MAX_TRIALS = 5;
const TECHNICAL_KEYS = ["model", "thinking", "tools"];

/** Valide une définition d'assistant ; toute clé inconnue est refusée. */
export function parseAssistant(raw: unknown, origin: AssistantDefinition["origin"]) {
  if (!isRecord(raw)) throw new AssistantError("Un assistant doit être un objet JSON.");
  rejectUnknown(raw, TOP_KEYS, "");
  if (typeof raw.id !== "string" || !ID.test(raw.id)) {
    throw new AssistantError("« id » : lettres minuscules, chiffres et tirets, 48 au plus.");
  }
  if (typeof raw.version !== "number" || !Number.isSafeInteger(raw.version) || raw.version < 1) {
    throw new AssistantError("« version » doit être un entier positif.");
  }
  const business = raw.business;
  if (!isRecord(business)) throw new AssistantError("« business » (fiche métier) est requise.");
  rejectUnknown(business, BUSINESS_KEYS, "business.");
  const technical = raw.technical ?? {};
  if (!isRecord(technical)) throw new AssistantError("« technical » doit être un objet.");
  rejectUnknown(technical, TECHNICAL_KEYS, "technical.");

  const model = technical.model;
  if (model !== undefined && (typeof model !== "string" || !MODEL.test(model))) {
    throw new AssistantError("« technical.model » s'écrit fournisseur/modèle.");
  }
  const thinking = technical.thinking;
  if (thinking !== undefined && !assistantThinkingLevels.includes(thinking as AssistantThinking)) {
    throw new AssistantError(`« technical.thinking » : ${assistantThinkingLevels.join(", ")}.`);
  }
  const tools = technical.tools;
  if (
    tools !== undefined &&
    (!Array.isArray(tools) ||
      tools.length > 64 ||
      !tools.every((tool) => typeof tool === "string" && TOOL.test(tool)))
  ) {
    throw new AssistantError("« technical.tools » est une liste de noms d'outils.");
  }

  const definition: AssistantDefinition = {
    id: raw.id,
    version: raw.version,
    origin,
    name: readLocalized(raw.name, "name", 60),
    ...(typeof raw.icon === "string" && raw.icon.length <= 8 ? { icon: raw.icon } : {}),
    business: {
      reason: readLocalized(business.reason, "business.reason", 300),
      mission: readText(business.mission, "business.mission"),
      whenToCall: readList(business.whenToCall, "business.whenToCall", true),
      outOfScope: readList(business.outOfScope, "business.outOfScope"),
      instructions: readText(business.instructions, "business.instructions"),
      deliverables: readList(business.deliverables, "business.deliverables"),
      ...(business.tone === undefined ? {} : { tone: readText(business.tone, "business.tone") }),
      successCriteria: readList(business.successCriteria, "business.successCriteria"),
      ...(business.trials === undefined ? {} : { trials: readTrials(business.trials) }),
    },
    technical: {
      ...(typeof model === "string" ? { model } : {}),
      ...(thinking === undefined ? {} : { thinking: thinking as AssistantThinking }),
      ...(tools === undefined ? {} : { tools: [...new Set(tools as string[])] }),
    },
  };
  return definition;
}

/** Instructions ajoutées au prompt système quand l'assistant est actif. */
export function assistantInstructions(assistant: AssistantDefinition): string {
  const { business } = assistant;
  const list = (title: string, items: readonly string[]) =>
    items.length > 0 ? [`${title} :`, ...items.map((item) => `- ${item}`)] : [];
  return [
    `# Assistant actif : ${frenchText(assistant.name)}`,
    `Tu travailles comme l'assistant « ${frenchText(assistant.name)} » de Jarvis. Raison métier : ${frenchText(business.reason)}`,
    `Mission : ${business.mission}`,
    ...list("Tu es appelé pour", business.whenToCall),
    ...list(
      "Hors de ton périmètre (dis-le à l'utilisateur et propose de revenir à Jarvis)",
      business.outOfScope,
    ),
    "Consignes :",
    business.instructions,
    ...list("Livrables attendus", business.deliverables),
    ...(business.tone ? [`Ton : ${business.tone}`] : []),
    ...list("Le travail est réussi quand", business.successCriteria),
  ].join("\n");
}

export function summarizeAssistant(assistant: AssistantDefinition): AssistantSummary {
  return {
    id: assistant.id,
    version: assistant.version,
    origin: assistant.origin,
    name: assistant.name,
    ...(assistant.icon ? { icon: assistant.icon } : {}),
    reason: assistant.business.reason,
    whenToCall: assistant.business.whenToCall,
    ...(assistant.technical.model ? { model: assistant.technical.model } : {}),
    ...(assistant.technical.tools ? { tools: assistant.technical.tools } : {}),
  };
}

export interface AssistantLoadError {
  readonly file: string;
  readonly error: string;
}

/** Assistants livrés, des paquets et de l'utilisateur, relus à chaque appel de `reload()`. */
export class AssistantStore {
  private assistants = new Map<string, AssistantDefinition>();
  private shippedVersions = new Map<string, number>();
  private errors: AssistantLoadError[] = [];

  constructor(
    private readonly builtinDir: string,
    readonly userDir: string,
    private readonly packageDirs: () => readonly string[] = () => [],
  ) {
    this.reload();
  }

  reload(): void {
    const next = new Map<string, AssistantDefinition>();
    const shipped = new Map<string, number>();
    const errors: AssistantLoadError[] = [];
    const sources: [string, AssistantDefinition["origin"]][] = [
      [this.builtinDir, "builtin"],
      ...this.packageDirs().map((dir): [string, AssistantDefinition["origin"]] => [dir, "package"]),
      [this.userDir, "user"],
    ];
    for (const [dir, origin] of sources) {
      for (const file of jsonFiles(dir)) {
        try {
          const assistant = readAssistantFile(file, origin);
          next.set(assistant.id, assistant);
          if (origin !== "user") shipped.set(assistant.id, assistant.version);
        } catch (error) {
          errors.push({ file, error: error instanceof Error ? error.message : String(error) });
        }
      }
    }
    this.assistants = next;
    this.shippedVersions = shipped;
    this.errors = errors;
  }

  list(): readonly AssistantDefinition[] {
    return [...this.assistants.values()].sort((a, b) =>
      frenchText(a.name).localeCompare(frenchText(b.name), "fr"),
    );
  }

  get(id: string): AssistantDefinition | undefined {
    return this.assistants.get(id);
  }

  /** La version que Jarvis ou un paquet livre, que l'utilisateur l'ait remplacée ou non. */
  shipped(id: string): number | undefined {
    return this.shippedVersions.get(id);
  }

  shippedAll(): Readonly<Record<string, number>> {
    return Object.fromEntries(this.shippedVersions);
  }

  loadErrors(): readonly AssistantLoadError[] {
    return this.errors;
  }
}

/** Lit et valide un fichier d'assistant. */
export function readAssistantFile(
  file: string,
  origin: AssistantDefinition["origin"],
): AssistantDefinition {
  if (statSync(file).size > MAX_FILE_BYTES) {
    throw new AssistantError("Le fichier est trop volumineux.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new AssistantError("Le fichier n'est pas un JSON valide.");
  }
  return parseAssistant(raw, origin);
}

/** Le fichier JSON d'un assistant : la définition sans son origine, qui dépend d'où il est lu. */
export function serializeAssistant(assistant: AssistantDefinition): string {
  const { origin: _origin, ...rest } = assistant;
  return `${JSON.stringify(rest, null, 2)}\n`;
}

/**
 * Dossiers d'assistants des paquets activés partout (`packages` des réglages de Pi, chemins
 * locaux) : la clé `jarvis.assistants` d'un paquet nomme un dossier à l'intérieur du paquet.
 */
export function packageAssistantDirs(piSettingsFile: string): string[] {
  let packages: unknown;
  try {
    packages = (JSON.parse(readFileSync(piSettingsFile, "utf8")) as { packages?: unknown })
      ?.packages;
  } catch {
    return [];
  }
  if (!Array.isArray(packages)) return [];
  return packages.flatMap((entry: unknown) => {
    const source = typeof entry === "string" ? entry : (entry as { source?: unknown })?.source;
    if (typeof source !== "string" || /^(?:npm:|git:|https?:|ssh:|git@)/.test(source)) return [];
    const dir = resolve(dirname(piSettingsFile), source);
    const assistantsDir = packageAssistantsDir(dir);
    return assistantsDir ? [assistantsDir] : [];
  });
}

/** Le dossier d'assistants d'un paquet, s'il en déclare un, toujours à l'intérieur du paquet. */
export function packageAssistantsDir(packageDir: string): string | undefined {
  try {
    const json = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as {
      jarvis?: { assistants?: unknown };
    };
    const declared = json.jarvis?.assistants;
    if (typeof declared !== "string") return undefined;
    const dir = resolve(packageDir, declared);
    const inside = relative(packageDir, dir);
    if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) return undefined;
    return existsSync(dir) ? dir : undefined;
  } catch {
    return undefined;
  }
}

/** Trouve un assistant par identifiant ou par nom, sans tenir compte de la casse ni des accents. */
export function findAssistant(
  assistants: readonly AssistantDefinition[],
  query: string,
): AssistantDefinition | undefined {
  const wanted = fold(query.replace(/^@/, ""));
  if (!wanted) return undefined;
  return (
    assistants.find((assistant) => assistant.id === wanted) ??
    assistants.find((assistant) =>
      [frenchText(assistant.name), englishText(assistant.name)].some(
        (name) => fold(name) === wanted,
      ),
    )
  );
}

export function frenchText(text: LocalizedText): string {
  return typeof text === "string" ? text : text.fr;
}

function englishText(text: LocalizedText): string {
  return typeof text === "string" ? text : (text.en ?? text.fr);
}

function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

function jsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => join(dir, name));
}

function rejectUnknown(record: Json, allowed: readonly string[], prefix: string): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) throw new AssistantError(`« ${prefix}${key} » : clé inconnue.`);
  }
}

function readText(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "" || value.length > MAX_TEXT) {
    throw new AssistantError(`« ${field} » doit être un texte non vide.`);
  }
  return value.trim();
}

function readLocalized(value: unknown, field: string, max: number): LocalizedText {
  if (typeof value === "string" && value.trim() && value.length <= max) return value.trim();
  if (
    isRecord(value) &&
    typeof value.fr === "string" &&
    value.fr.trim() &&
    value.fr.length <= max &&
    (value.en === undefined || (typeof value.en === "string" && value.en.length <= max)) &&
    Object.keys(value).every((key) => key === "fr" || key === "en")
  ) {
    return typeof value.en === "string" && value.en.trim()
      ? { fr: value.fr.trim(), en: value.en.trim() }
      : { fr: value.fr.trim() };
  }
  throw new AssistantError(`« ${field} » doit être un texte, ou { "fr": …, "en": … }.`);
}

function readTrials(value: unknown): readonly AssistantTrialCase[] {
  if (!Array.isArray(value) || value.length > MAX_TRIALS) {
    throw new AssistantError(`« business.trials » : ${MAX_TRIALS} cas d'essai au plus.`);
  }
  return value.map((item: unknown, index) => {
    if (!isRecord(item)) throw new AssistantError(`« business.trials[${index}] » : objet attendu.`);
    rejectUnknown(item, TRIAL_KEYS, `business.trials[${index}].`);
    const request = readText(item.request, `business.trials[${index}].request`);
    const expected =
      item.expected === undefined || item.expected === ""
        ? undefined
        : readText(item.expected, `business.trials[${index}].expected`);
    return expected ? { request, expected } : { request };
  });
}

function readList(value: unknown, field: string, required = false): readonly string[] {
  if (value === undefined && !required) return [];
  if (
    !Array.isArray(value) ||
    (required && value.length === 0) ||
    value.length > MAX_ITEMS ||
    !value.every((item) => typeof item === "string" && item.trim() && item.length <= 500)
  ) {
    throw new AssistantError(
      `« ${field} » doit être une liste de textes${required ? " non vide" : ""}.`,
    );
  }
  return value.map((item: string) => item.trim());
}
