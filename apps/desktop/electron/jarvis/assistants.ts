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
  AssistantBudget,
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
const TECHNICAL_KEYS = ["model", "thinking", "tools", "folders", "network", "budget"];
const BUDGET_KEYS = ["turnTokens", "turnCost", "conversationCost"] as const;
const MAX_RESTRICTIONS = 20;
// Un nom d'hôte (`*.` pour ses sous-domaines) ou une adresse IPv4.
const HOST =
  /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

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

  const folders = technical.folders === undefined ? undefined : readFolders(technical.folders);
  const network = technical.network === undefined ? undefined : readHosts(technical.network);
  const budget = technical.budget === undefined ? undefined : readBudget(technical.budget);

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
      ...(folders === undefined ? {} : { folders }),
      ...(network === undefined ? {} : { network }),
      ...(budget === undefined ? {} : { budget }),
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
    /** Assistants de la configuration de l'agence (issue #44), déjà validés. */
    private readonly agency: () => readonly AssistantDefinition[] = () => [],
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
    const agency = new Map(this.agency().map((assistant) => [assistant.id, assistant]));
    for (const [dir, origin] of sources) {
      if (origin === "user") {
        for (const assistant of agency.values()) {
          next.set(assistant.id, assistant);
          shipped.set(assistant.id, assistant.version);
        }
      }
      for (const file of jsonFiles(dir)) {
        try {
          const read = readAssistantFile(file, origin);
          const locked = agency.get(read.id);
          if (locked && origin !== "user") continue;
          const assistant = locked ? narrowToAgency(read, locked) : read;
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

  /** L'assistant de l'agence, si elle en fournit un sous cet identifiant. */
  agencyVersion(id: string): AssistantDefinition | undefined {
    return this.agency().find((assistant) => assistant.id === id);
  }
}

/**
 * La version de l'utilisateur d'un assistant de l'agence ne peut que restreindre (issue #44) :
 * ses outils sont ceux de l'agence qu'il garde ; modèle, dossiers, réseau et budget restent ceux
 * de l'agence. Les consignes et la fiche métier sont les siennes.
 */
export function narrowToAgency(
  user: AssistantDefinition,
  agency: AssistantDefinition,
): AssistantDefinition {
  const allowed = agency.technical.tools;
  const tools = allowed
    ? (user.technical.tools ?? allowed).filter((tool) => allowed.includes(tool))
    : user.technical.tools;
  const { model, folders, network, budget } = agency.technical;
  const { model: _m, folders: _f, network: _n, budget: _b, tools: _t, ...rest } = user.technical;
  return {
    ...user,
    technical: {
      ...rest,
      ...(tools ? { tools } : {}),
      ...(model ? { model } : {}),
      ...(folders ? { folders } : {}),
      ...(network ? { network } : {}),
      ...(budget ? { budget } : {}),
    },
  };
}

/** Outils qu'une version de l'utilisateur ajouterait à l'assistant verrouillé de l'agence. */
export function toolsBeyondAgency(
  user: AssistantDefinition,
  agency: AssistantDefinition,
): string[] {
  const allowed = agency.technical.tools;
  if (!allowed) return [];
  if (!user.technical.tools) return ["*"];
  return user.technical.tools.filter((tool) => !allowed.includes(tool));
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

/** Dossiers d'écriture : relatifs au dossier de la discussion (sans en sortir), ou absolus. */
function readFolders(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.length > MAX_RESTRICTIONS) {
    throw new AssistantError(
      `« technical.folders » : une liste de ${MAX_RESTRICTIONS} dossiers au plus.`,
    );
  }
  const folders = value.map((item: unknown) => {
    const folder = typeof item === "string" ? item.trim() : "";
    if (
      !folder ||
      folder.length > 500 ||
      folder.includes("\0") ||
      (!isAbsolute(folder) && !folder.startsWith("~/") && folder.split(/[\\/]/).includes(".."))
    ) {
      throw new AssistantError(
        "« technical.folders » : chaque dossier est relatif au dossier de la discussion (sans « .. ») ou absolu.",
      );
    }
    return folder;
  });
  return [...new Set(folders)];
}

/** Hôtes joignables : `exemple.fr`, `*.exemple.fr` (ses sous-domaines) ou une adresse IPv4. */
function readHosts(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.length > MAX_RESTRICTIONS) {
    throw new AssistantError(
      `« technical.network » : une liste de ${MAX_RESTRICTIONS} hôtes au plus.`,
    );
  }
  const hosts = value.map((item: unknown) => {
    const host = typeof item === "string" ? item.trim().toLowerCase() : "";
    if (host.length > 253 || !HOST.test(host)) {
      throw new AssistantError(
        `« technical.network » : « ${String(item)} » n'est pas un nom d'hôte (exemple.fr, *.exemple.fr).`,
      );
    }
    return host;
  });
  return [...new Set(hosts)];
}

function readBudget(value: unknown): AssistantBudget {
  if (!isRecord(value)) throw new AssistantError("« technical.budget » doit être un objet.");
  rejectUnknown(value, BUDGET_KEYS, "technical.budget.");
  const budget: { -readonly [K in keyof AssistantBudget]: number } = {};
  for (const key of BUDGET_KEYS) {
    const amount = value[key];
    if (amount === undefined) continue;
    const valid =
      typeof amount === "number" &&
      Number.isFinite(amount) &&
      amount > 0 &&
      (key === "turnTokens" ? Number.isSafeInteger(amount) && amount <= 1e9 : amount <= 10_000);
    if (!valid) {
      throw new AssistantError(
        key === "turnTokens"
          ? "« technical.budget.turnTokens » : un nombre entier de jetons, positif."
          : `« technical.budget.${key} » : un montant positif en dollars, 10 000 au plus.`,
      );
    }
    budget[key] = amount;
  }
  if (Object.keys(budget).length === 0) {
    throw new AssistantError("« technical.budget » : au moins un plafond.");
  }
  return budget;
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
