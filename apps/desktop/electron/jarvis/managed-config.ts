/**
 * Configuration centralisée signée, fournie par le serveur de l'agence.
 *
 * Format sur le fil : { "payload": "<JSON du bundle encodé en base64>", "signature": "<Ed25519 base64>" }
 * La signature porte sur les octets exacts du payload décodé.
 * Règle de sûreté : un bundle invalide, mal signé ou expiré n'écrase jamais le dernier bundle valide.
 */
import { APPROVAL_MODES, isApprovalMode, type ApprovalsConfig } from "../../contracts/approvals";
import type { AssistantDefinition } from "../../contracts/assistants";
import type { AuditConfig } from "../../contracts/audit";
import type { LocalizedText, PackageSource } from "../../contracts/packages";
import type { SuggestedTool, ToolsConfig } from "../../contracts/tool-policy";
import { parseMcpCatalog, type McpCatalogEntry } from "./mcp-catalog";
import { parseAssistant } from "./assistants";
import type { SandboxConfig } from "./sandbox";
import { parseAgencySettings, type AgencySettings } from "./managed-settings";
import { createModelAllowList, parseModelRef } from "./model-policy";
import type { OidcProviderConfig } from "./oidc";
import type { RequestAuthRule } from "./request-auth";
import { createPublicKey, verify } from "node:crypto";

import type { EgressPolicy } from "./egress-guard";

export const MANAGED_CONFIG_VERSION = 1;

export interface KnowledgeSource {
  readonly id: string;
  readonly url: string;
}

export interface UpdatesConfig {
  /** Serveur de mise à jour de l'agence : `<server>/<canal>/jarvis-update.json`. */
  readonly server?: string;
  /** Canal suivi ; absent : celui de la version installée. */
  readonly channel?: "stable" | "nightly";
  /** Faux : aucune vérification automatique (le menu reste disponible). */
  readonly autoCheck: boolean;
}

export interface ManagedConfigBundle {
  readonly version: typeof MANAGED_CONFIG_VERSION;
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly systemPrompt: string;
  readonly egress: EgressPolicy;
  readonly models?: { readonly allowed: readonly string[]; readonly default?: string };
  readonly packages: readonly string[];
  readonly knowledge: readonly KnowledgeSource[];
  readonly features: { readonly developerMode: boolean };
  /** Passerelle de modèles de l'agence (LiteLLM), compatible OpenAI (issue #7). */
  readonly llm?: ManagedLlm;
  /** Réglages administrés : valeur, défaut, verrouillage (issue #41). */
  readonly settings?: AgencySettings;
  /** Serveur de traces des requêtes Internet (issue #42). */
  readonly traces?: { readonly url: string };
  /** Mises à jour de l'application (issue #35) : serveur de l'agence, canal suivi. */
  readonly updates?: UpdatesConfig;
  /** Journal d'audit (issue #31) ; absent : désactivé. */
  readonly audit?: AuditConfig;
  /** Bac à sable des commandes (issue #55) ; absent : défaut de l'application. */
  readonly sandbox?: SandboxConfig;
  /** Validation des actions de l'agent (issue #53) ; absent : « demander », modifiable. */
  readonly approvals?: ApprovalsConfig;
  /** Assistants de l'agence (issue #44) : verrouillés, l'utilisateur peut les restreindre. */
  readonly assistants?: readonly AssistantDefinition[];
  /** Outils validés et proposés par l'agence (issue #33, décision D13). */
  readonly tools?: ToolsConfig;
  /** Catalogue de serveurs MCP de l'agence (issue #34). */
  readonly mcpServers?: readonly McpCatalogEntry[];
  /** Fournisseurs d'identité OIDC (issue #16) : sans eux, pas d'écran de connexion. */
  readonly auth?: {
    readonly providers: readonly OidcProviderConfig[];
    /** Destinations des appels de l'agent qui reçoivent le jeton et des en-têtes (issue #18). */
    readonly destinations?: readonly RequestAuthRule[];
  };
}

export interface ManagedLlmModel {
  readonly id: string;
  readonly label?: string;
  readonly contextWindow?: number;
  readonly maxOutputTokens?: number;
  readonly reasoning?: boolean;
  readonly images?: boolean;
}

export interface ManagedLlm {
  /** Identifiant du fournisseur dans Jarvis, `agence` par défaut. */
  readonly providerId: string;
  readonly baseUrl: string;
  /** Clé d'API ou référence `$VARIABLE` (jamais de secret en clair dans le dépôt). */
  readonly apiKey?: string;
  readonly models: readonly ManagedLlmModel[];
}

export interface SignedEnvelope {
  readonly payload: string;
  readonly signature: string;
}

const MAX_PROMPT_LENGTH = 64_000;

function fail(message: string): never {
  throw new Error(`Configuration agence invalide : ${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    fail(`${field} doit être une liste de chaînes`);
  }
  return value as string[];
}

function isoDate(value: unknown, field: string): string {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
    fail(`${field} doit être une date ISO`);
  }
  return value;
}

function parseEgress(value: unknown): EgressPolicy {
  if (!isRecord(value)) fail("egress manquant");
  switch (value.mode) {
    case "open":
      return { mode: "open" };
    case "deny-all":
      return { mode: "deny-all" };
    case "allowlist":
      return { mode: "allowlist", hosts: stringArray(value.hosts, "egress.hosts") };
    case "intranet":
      return { mode: "intranet", hosts: stringArray(value.hosts ?? [], "egress.hosts") };
    default:
      return fail("egress.mode doit valoir intranet, allowlist, deny-all ou open");
  }
}

function positiveInteger(value: unknown, field: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    fail(`${field} doit être un entier positif`);
  }
  return value;
}

function parseLlm(value: unknown): ManagedLlm {
  if (!isRecord(value)) fail("llm doit être un objet");
  if (typeof value.baseUrl !== "string" || !/^https?:\/\//.test(value.baseUrl)) {
    fail("llm.baseUrl doit être une URL http(s)");
  }
  const providerId = value.providerId ?? "agence";
  if (typeof providerId !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(providerId)) {
    fail("llm.providerId : minuscules, chiffres et tirets");
  }
  if (value.apiKey !== undefined && typeof value.apiKey !== "string") {
    fail("llm.apiKey doit être une chaîne");
  }
  if (!Array.isArray(value.models) || value.models.length === 0) {
    fail("llm.models doit lister au moins un modèle");
  }
  const models = value.models.map((entry: unknown, index): ManagedLlmModel => {
    if (!isRecord(entry) || typeof entry.id !== "string" || entry.id.length === 0) {
      fail(`llm.models[${index}].id manquant`);
    }
    const contextWindow = positiveInteger(
      entry.contextWindow,
      `llm.models[${index}].contextWindow`,
    );
    const maxOutputTokens = positiveInteger(
      entry.maxOutputTokens,
      `llm.models[${index}].maxOutputTokens`,
    );
    return {
      id: entry.id,
      ...(typeof entry.label === "string" ? { label: entry.label } : {}),
      ...(contextWindow ? { contextWindow } : {}),
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
      ...(entry.reasoning === true ? { reasoning: true } : {}),
      ...(entry.images === true ? { images: true } : {}),
    };
  });
  return {
    providerId,
    baseUrl: value.baseUrl,
    ...(typeof value.apiKey === "string" ? { apiKey: value.apiKey } : {}),
    models,
  };
}

function parseDestinations(value: unknown): RequestAuthRule[] {
  if (!Array.isArray(value)) fail("auth.destinations doit être une liste");
  return value.map((entry: unknown, index): RequestAuthRule => {
    const at = `auth.destinations[${index}]`;
    if (!isRecord(entry)) fail(`${at} doit être un objet`);
    const hosts = stringArray(entry.hosts, `${at}.hosts`);
    if (hosts.length === 0) fail(`${at}.hosts doit lister au moins un hôte`);
    if (entry.bearer !== undefined && typeof entry.bearer !== "boolean") {
      fail(`${at}.bearer doit être un booléen`);
    }
    let headers: Record<string, string> | undefined;
    if (entry.headers !== undefined) {
      if (!isRecord(entry.headers)) fail(`${at}.headers doit être un objet`);
      headers = {};
      for (const [name, headerValue] of Object.entries(entry.headers)) {
        if (!/^[A-Za-z0-9-]{1,64}$/.test(name) || typeof headerValue !== "string") {
          fail(`${at}.headers.${name} : nom d'en-tête ou valeur invalide`);
        }
        if (/[\r\n]/.test(headerValue)) fail(`${at}.headers.${name} : retour à la ligne interdit`);
        headers[name] = headerValue;
      }
    }
    return {
      hosts,
      ...(entry.bearer === true ? { bearer: true } : {}),
      ...(headers ? { headers } : {}),
    };
  });
}

function parseAuth(value: unknown): {
  providers: OidcProviderConfig[];
  destinations?: RequestAuthRule[];
} {
  if (!isRecord(value) || !Array.isArray(value.providers) || value.providers.length === 0) {
    fail("auth.providers doit lister au moins un fournisseur");
  }
  const ids = new Set<string>();
  const providers = value.providers.map((entry: unknown, index): OidcProviderConfig => {
    const at = `auth.providers[${index}]`;
    if (!isRecord(entry)) fail(`${at} doit être un objet`);
    const { id, label, issuer, clientId, scopes, adminRole } = entry;
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) {
      fail(`${at}.id : minuscules, chiffres et tirets`);
    }
    if (ids.has(id)) fail(`${at}.id en double : ${id}`);
    ids.add(id);
    if (typeof label !== "string" || !label.trim()) fail(`${at}.label manquant`);
    if (typeof issuer !== "string" || !/^https?:\/\//.test(issuer)) {
      fail(`${at}.issuer doit être une URL http(s)`);
    }
    if (typeof clientId !== "string" || !clientId) fail(`${at}.clientId manquant`);
    if (adminRole !== undefined && typeof adminRole !== "string") {
      fail(`${at}.adminRole doit être une chaîne`);
    }
    return {
      id,
      label,
      issuer,
      clientId,
      ...(scopes === undefined ? {} : { scopes: stringArray(scopes, `${at}.scopes`) }),
      ...(typeof adminRole === "string" ? { adminRole } : {}),
    };
  });
  const destinations =
    value.destinations === undefined ? undefined : parseDestinations(value.destinations);
  return { providers, ...(destinations ? { destinations } : {}) };
}

export const DEFAULT_APPROVALS: ApprovalsConfig = {
  defaultMode: "ask",
  locked: false,
  offeredModes: APPROVAL_MODES,
  allowedTools: [],
  commandPrefixes: [],
  reviewer: { enabled: true, observe: false, timeoutMs: 30_000 },
};

function parseReviewer(value: unknown): ApprovalsConfig["reviewer"] {
  if (value === undefined) return DEFAULT_APPROVALS.reviewer;
  if (!isRecord(value)) fail("approvals.reviewer doit être un objet");
  const timeoutMs = value.timeoutMs ?? 30_000;
  if (typeof timeoutMs !== "number" || timeoutMs < 1000 || timeoutMs > 120_000) {
    fail("approvals.reviewer.timeoutMs : de 1000 à 120000");
  }
  const model = value.model;
  if (model !== undefined && (typeof model !== "string" || !parseModelRef(model))) {
    fail("approvals.reviewer.model : fournisseur:modèle");
  }
  return {
    enabled: value.enabled !== false,
    observe: value.observe === true,
    timeoutMs,
    ...(typeof model === "string" ? { model } : {}),
  };
}

function parseApprovals(value: unknown): ApprovalsConfig {
  if (!isRecord(value)) fail("approvals doit être un objet");
  const defaultMode = value.defaultMode ?? "ask";
  if (!isApprovalMode(defaultMode)) fail(`approvals.defaultMode : ${APPROVAL_MODES.join(", ")}`);
  const offered =
    value.offeredModes === undefined
      ? [...APPROVAL_MODES]
      : stringArray(value.offeredModes, "approvals.offeredModes");
  if (!offered.every(isApprovalMode)) fail(`approvals.offeredModes : ${APPROVAL_MODES.join(", ")}`);
  const offeredModes = offered.filter(isApprovalMode);
  if (!offeredModes.includes(defaultMode))
    fail("approvals.defaultMode doit figurer dans offeredModes");
  return {
    defaultMode,
    locked: value.locked === true,
    offeredModes,
    allowedTools: stringArray(value.allowedTools ?? [], "approvals.allowedTools"),
    commandPrefixes: stringArray(value.commandPrefixes ?? [], "approvals.commandPrefixes"),
    reviewer: parseReviewer(value.reviewer),
  };
}

function parseSandbox(value: unknown): SandboxConfig {
  if (!isRecord(value)) fail("sandbox doit être un objet");
  const mode = value.mode ?? "required";
  if (mode !== "off" && mode !== "preferred" && mode !== "required") {
    fail('sandbox.mode : "off", "preferred" ou "required"');
  }
  const paths = (field: string) => {
    const list = stringArray(value[field] ?? [], `sandbox.${field}`);
    if (!list.every((path) => path.startsWith("/"))) fail(`sandbox.${field} : chemins absolus`);
    return list;
  };
  return { mode, readPaths: paths("readPaths"), writePaths: paths("writePaths") };
}

function parseUpdates(value: unknown): UpdatesConfig {
  if (!isRecord(value)) fail("updates doit être un objet");
  let server: string | undefined;
  if (value.server !== undefined) {
    let url: URL | undefined;
    try {
      url = typeof value.server === "string" ? new URL(value.server) : undefined;
    } catch {
      url = undefined;
    }
    if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) {
      fail("updates.server doit être une URL http(s)");
    }
    if (url.username || url.password || url.search || url.hash) {
      fail("updates.server : ni identifiants, ni paramètres, ni ancre");
    }
    server = url.toString().replace(/\/+$/, "");
  }
  const channel = value.channel;
  if (channel !== undefined && channel !== "stable" && channel !== "nightly") {
    fail('updates.channel : "stable" ou "nightly"');
  }
  return {
    ...(server ? { server } : {}),
    ...(channel ? { channel } : {}),
    autoCheck: value.autoCheck !== false,
  };
}

function parseAudit(value: unknown): AuditConfig {
  if (!isRecord(value)) fail("audit doit être un objet");
  const content = value.content ?? "none";
  if (content !== "none" && content !== "redacted") fail('audit.content : "none" ou "redacted"');
  const retentionDays = value.retentionDays ?? 14;
  if (
    typeof retentionDays !== "number" ||
    !Number.isInteger(retentionDays) ||
    retentionDays < 1 ||
    retentionDays > 365
  ) {
    fail("audit.retentionDays : entier de 1 à 365");
  }
  const onWriteFailure = value.onWriteFailure ?? "best-effort";
  if (onWriteFailure !== "best-effort" && onWriteFailure !== "fail-closed") {
    fail('audit.onWriteFailure : "best-effort" ou "fail-closed"');
  }
  return { enabled: value.enabled === true, content, retentionDays, onWriteFailure };
}

export function parseManagedConfig(raw: unknown): ManagedConfigBundle {
  if (!isRecord(raw)) fail("objet attendu");
  if (raw.version !== MANAGED_CONFIG_VERSION) fail(`version ${String(raw.version)} non supportée`);
  if (typeof raw.systemPrompt !== "string" || raw.systemPrompt.length > MAX_PROMPT_LENGTH) {
    fail("systemPrompt manquant ou trop long");
  }
  const knowledgeRaw = raw.knowledge ?? [];
  if (!Array.isArray(knowledgeRaw)) fail("knowledge doit être une liste");
  const knowledge = knowledgeRaw.map((entry: unknown, index): KnowledgeSource => {
    if (!isRecord(entry) || typeof entry.id !== "string" || typeof entry.url !== "string") {
      fail(`knowledge[${index}] doit contenir id et url`);
    }
    if (!entry.url.startsWith("https://")) fail(`knowledge[${index}].url doit être en https`);
    return { id: entry.id, url: entry.url };
  });
  let models: ManagedConfigBundle["models"];
  if (raw.models !== undefined) {
    if (!isRecord(raw.models)) fail("models doit être un objet");
    const allowed = stringArray(raw.models.allowed, "models.allowed");
    const def = raw.models.default;
    const ref = typeof def === "string" ? parseModelRef(def) : undefined;
    if (def !== undefined && (!ref || !createModelAllowList(allowed)(ref.provider, ref.model))) {
      fail("models.default doit figurer dans models.allowed");
    }
    models = typeof def === "string" ? { allowed, default: def } : { allowed };
  }
  const features = isRecord(raw.features) ? raw.features : {};
  const bundle: ManagedConfigBundle = {
    version: MANAGED_CONFIG_VERSION,
    issuedAt: isoDate(raw.issuedAt, "issuedAt"),
    expiresAt: isoDate(raw.expiresAt, "expiresAt"),
    systemPrompt: raw.systemPrompt,
    egress: parseEgress(raw.egress),
    packages: stringArray(raw.packages ?? [], "packages"),
    knowledge,
    features: { developerMode: features.developerMode === true },
  };
  const llm = raw.llm === undefined ? undefined : parseLlm(raw.llm);
  let settings: AgencySettings | undefined;
  try {
    settings = raw.settings === undefined ? undefined : parseAgencySettings(raw.settings);
  } catch (error) {
    fail((error as Error).message);
  }
  let traces: ManagedConfigBundle["traces"];
  if (raw.traces !== undefined) {
    if (!isRecord(raw.traces) || typeof raw.traces.url !== "string") fail("traces.url manquant");
    if (!/^https?:\/\//.test(raw.traces.url)) fail("traces.url doit être une URL http(s)");
    traces = { url: raw.traces.url };
  }
  const auth = raw.auth === undefined ? undefined : parseAuth(raw.auth);
  const audit = raw.audit === undefined ? undefined : parseAudit(raw.audit);
  const approvals = raw.approvals === undefined ? undefined : parseApprovals(raw.approvals);
  const sandbox = raw.sandbox === undefined ? undefined : parseSandbox(raw.sandbox);
  const updates = raw.updates === undefined ? undefined : parseUpdates(raw.updates);
  const assistants =
    raw.assistants === undefined ? undefined : parseAgencyAssistants(raw.assistants);
  const tools = raw.tools === undefined ? undefined : parseTools(raw.tools);
  const mcpServers = raw.mcpServers === undefined ? undefined : parseMcpCatalog(raw.mcpServers);
  return {
    ...bundle,
    ...(tools ? { tools } : {}),
    ...(mcpServers ? { mcpServers } : {}),
    ...(assistants ? { assistants } : {}),
    ...(updates ? { updates } : {}),
    ...(approvals ? { approvals } : {}),
    ...(sandbox ? { sandbox } : {}),
    ...(audit ? { audit } : {}),
    ...(auth ? { auth } : {}),
    ...(traces ? { traces } : {}),
    ...(models ? { models } : {}),
    ...(llm ? { llm } : {}),
    ...(settings ? { settings } : {}),
  };
}

const TOOL_PATTERN = /^[A-Za-z0-9_.:-]+\*?$|^\*$/;
const PACKAGE_ID = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;

function localizedText(value: unknown, field: string): LocalizedText {
  if (typeof value === "string" && value.trim() && value.length <= 500) return value;
  if (
    isRecord(value) &&
    typeof value.fr === "string" &&
    value.fr.trim() &&
    value.fr.length <= 500 &&
    (value.en === undefined || (typeof value.en === "string" && value.en.length <= 500))
  ) {
    return value.en === undefined ? { fr: value.fr } : { fr: value.fr, en: value.en };
  }
  fail(`${field} : texte ou { fr, en } de 500 caractères au plus`);
}

function suggestedSource(value: unknown, field: string): PackageSource {
  if (!isRecord(value)) fail(`${field} : { kind, url } ou { kind, path } attendu`);
  if (value.kind === "git") {
    if (typeof value.url !== "string" || !/^(https:\/\/|git@|ssh:\/\/)/.test(value.url)) {
      fail(`${field}.url : dépôt git en https ou ssh`);
    }
    return { kind: "git", url: value.url };
  }
  if (value.kind === "folder" || value.kind === "archive") {
    if (typeof value.path !== "string" || !value.path.startsWith("/")) {
      fail(`${field}.path : chemin absolu attendu`);
    }
    return { kind: value.kind, path: value.path };
  }
  fail(`${field}.kind : git, folder ou archive`);
}

/** Bloc `tools` : motifs des outils validés, paquets d'outils proposés (issue #33). */
function parseTools(raw: unknown): ToolsConfig {
  if (!isRecord(raw)) fail("tools doit être un objet");
  let allowed: string[] | undefined;
  if (raw.allowed !== undefined) {
    allowed = stringArray(raw.allowed, "tools.allowed");
    if (allowed.length > 500) fail("tools.allowed : 500 motifs au plus");
    for (const pattern of allowed) {
      if (!TOOL_PATTERN.test(pattern)) fail(`tools.allowed : motif invalide « ${pattern} »`);
    }
  }
  const suggestedRaw = raw.suggested ?? [];
  if (!Array.isArray(suggestedRaw) || suggestedRaw.length > 50) {
    fail("tools.suggested : liste de 50 paquets au plus");
  }
  const ids = new Set<string>();
  const suggested = suggestedRaw.map((entry: unknown, index): SuggestedTool => {
    const at = `tools.suggested[${index}]`;
    if (!isRecord(entry)) fail(`${at} doit être un objet`);
    if (typeof entry.id !== "string" || !PACKAGE_ID.test(entry.id)) {
      fail(`${at}.id : nom du paquet (package.json)`);
    }
    if (ids.has(entry.id)) fail(`${at}.id en double : ${entry.id}`);
    ids.add(entry.id);
    return {
      id: entry.id,
      label: localizedText(entry.label, `${at}.label`),
      ...(entry.description === undefined
        ? {}
        : { description: localizedText(entry.description, `${at}.description`) }),
      source: suggestedSource(entry.source, `${at}.source`),
    };
  });
  return allowed ? { allowed, suggested } : { suggested };
}

/** Assistants fournis par l'agence : 50 au plus, identifiants uniques, chacun validé. */
function parseAgencyAssistants(raw: unknown): AssistantDefinition[] {
  if (!Array.isArray(raw) || raw.length > 50)
    fail("assistants : une liste de 50 assistants au plus");
  const seen = new Set<string>();
  return raw.map((entry, index) => {
    let assistant: AssistantDefinition;
    try {
      assistant = parseAssistant(entry, "agency");
    } catch (error) {
      fail(`assistants[${index}] : ${(error as Error).message}`);
    }
    if (seen.has(assistant.id)) fail(`assistants[${index}] : « ${assistant.id} » est en double`);
    seen.add(assistant.id);
    return assistant;
  });
}

/**
 * Vérifie la signature Ed25519 puis valide le contenu. Lève une erreur au moindre doute. Avec
 * plusieurs clés (rotation, issue #100), une seule doit valider la signature.
 */
export function openSignedConfig(
  envelope: unknown,
  publicKeyPem: string | readonly string[],
  now: Date = new Date(),
): ManagedConfigBundle {
  if (
    !isRecord(envelope) ||
    typeof envelope.payload !== "string" ||
    typeof envelope.signature !== "string"
  ) {
    fail("enveloppe signée attendue { payload, signature }");
  }
  const payload = Buffer.from(envelope.payload, "base64");
  const signature = Buffer.from(envelope.signature, "base64");
  const pems = typeof publicKeyPem === "string" ? [publicKeyPem] : publicKeyPem;
  if (pems.length === 0) fail("aucune clé publique");
  const verified = pems.some((pem) => {
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== "ed25519") fail("la clé publique doit être Ed25519");
    return verify(null, payload, key, signature);
  });
  if (!verified) fail("signature incorrecte");

  let json: unknown;
  try {
    json = JSON.parse(payload.toString("utf8"));
  } catch {
    fail("payload JSON illisible");
  }
  const bundle = parseManagedConfig(json);
  if (Date.parse(bundle.expiresAt) <= now.getTime()) fail("bundle expiré");
  if (Date.parse(bundle.issuedAt) > now.getTime() + 5 * 60_000) fail("bundle daté du futur");
  return bundle;
}
