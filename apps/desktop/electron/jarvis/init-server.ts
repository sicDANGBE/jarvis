/**
 * Appel d'initialisation (issue #100, contrat validé dans docs/api-initialisation.md, issue #6).
 *
 * - `jarvis-config.json` porte un bloc `server: { url, publicKeys: [{ keyId, pem }] }`, lu dans
 *   toutes les versions : c'est l'agence qui le dépose au déploiement.
 * - Jarvis fait un `GET` sans aucune donnée du poste, avec `If-None-Match` (l'`issuedAt` du cache) et,
 *   une fois l'utilisateur connecté, son jeton OIDC.
 * - La réponse est une enveloppe signée en Ed25519 ; `keyId` désigne la clé parmi celles de la
 *   configuration initiale, sans `keyId` chaque clé est essayée.
 * - La dernière enveloppe valide est gardée telle quelle et revérifiée à chaque lecture ; un bundle
 *   plus ancien que le cache est refusé (#5), un bundle servi qui porte `llm.apiKey` aussi.
 */
import { createPublicKey } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { openSignedConfig, type ManagedConfigBundle } from "./managed-config";
import type { NetworkPolicy } from "./network-gateway";

export const INIT_CACHE_FILE = "init-config.json";
export const INIT_DENIAL_FILE = "init-denied.json";
export const INIT_REFRESH_MS = 6 * 3600_000;
export const INIT_TIMEOUT_MS = 10_000;
const MAX_KEYS = 5;
const MAX_ENVELOPE_BYTES = 2 * 1024 * 1024;
const MAX_DENIAL_LENGTH = 300;
const KEY_ID = /^[A-Za-z0-9._-]{1,64}$/;

export interface InitServerKey {
  readonly keyId?: string;
  readonly pem: string;
}

export interface InitServerConfig {
  readonly url: string;
  readonly publicKeys: readonly InitServerKey[];
}

function fail(message: string): never {
  throw new Error(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** HTTP n'est admis que vers la boucle locale (proxy local, tests) : la signature reste vérifiée. */
function isLoopback(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/** Valide le bloc `server` de `jarvis-config.json`. */
export function parseServerBlock(raw: unknown): InitServerConfig {
  if (!isRecord(raw)) fail("server doit être un objet { url, publicKeys }");
  let url: URL;
  try {
    url = new URL(typeof raw.url === "string" ? raw.url : "");
  } catch {
    fail("server.url doit être une URL https");
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback(url.hostname))) {
    fail("server.url doit être en https");
  }
  if (url.username || url.password || url.hash) fail("server.url : ni identifiants, ni ancre");
  const keys = raw.publicKeys;
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > MAX_KEYS) {
    fail(`server.publicKeys doit lister de 1 à ${MAX_KEYS} clés`);
  }
  const ids = new Set<string>();
  const publicKeys = keys.map((entry: unknown, index): InitServerKey => {
    const at = `server.publicKeys[${index}]`;
    if (!isRecord(entry) || typeof entry.pem !== "string") fail(`${at}.pem manquant`);
    let type: string | undefined;
    try {
      type = createPublicKey(entry.pem).asymmetricKeyType;
    } catch {
      fail(`${at}.pem illisible`);
    }
    if (type !== "ed25519") fail(`${at} doit être une clé Ed25519`);
    if (entry.keyId === undefined) return { pem: entry.pem };
    if (typeof entry.keyId !== "string" || !KEY_ID.test(entry.keyId)) {
      fail(`${at}.keyId : lettres, chiffres, point, tiret, souligné (64 au plus)`);
    }
    if (ids.has(entry.keyId)) fail(`${at}.keyId en double : ${entry.keyId}`);
    ids.add(entry.keyId);
    return { keyId: entry.keyId, pem: entry.pem };
  });
  return { url: url.toString(), publicKeys };
}

export type InitServerSetup =
  | { readonly status: "absent" }
  | { readonly status: "loaded"; readonly server: InitServerConfig }
  | { readonly status: "invalid"; readonly error: string };

/** Lit le seul bloc `server` de `<userData>/jarvis-config.json`, quelle que soit la version. */
export function readInitServerConfig(
  configPath: string,
  readFile: (path: string) => string = (path) => readFileSync(path, "utf8"),
): InitServerSetup {
  let raw: unknown;
  try {
    raw = JSON.parse(readFile(configPath));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { status: "absent" };
    return { status: "invalid", error: (error as Error).message };
  }
  if (!isRecord(raw) || raw.server === undefined) return { status: "absent" };
  try {
    return { status: "loaded", server: parseServerBlock(raw.server) };
  } catch (error) {
    return { status: "invalid", error: (error as Error).message };
  }
}

/** Vérifie une enveloppe servie : clé désignée par `keyId`, signature, dates, pas de clé d'API. */
export function openInitEnvelope(
  envelope: unknown,
  keys: readonly InitServerKey[],
  now: Date = new Date(),
): ManagedConfigBundle {
  let candidates = keys;
  if (isRecord(envelope) && envelope.keyId !== undefined) {
    if (typeof envelope.keyId !== "string") fail("keyId doit être une chaîne");
    candidates = keys.filter((key) => key.keyId === envelope.keyId);
    if (candidates.length === 0) fail(`clé ${envelope.keyId} inconnue de la configuration`);
  }
  const bundle = openSignedConfig(
    envelope,
    candidates.map((key) => key.pem),
    now,
  );
  if (bundle.llm?.apiKey !== undefined) {
    fail("llm.apiKey est refusé dans une configuration servie : utilisez le coffre ou OIDC");
  }
  return bundle;
}

export interface CachedInitConfig {
  readonly bundle: ManagedConfigBundle;
  readonly expired: boolean;
}

export type InitOutcome =
  | { readonly kind: "updated"; readonly bundle: ManagedConfigBundle }
  | { readonly kind: "unchanged" }
  | { readonly kind: "denied"; readonly message: string }
  | { readonly kind: "failed"; readonly error: string };

export interface InitClientOptions {
  readonly server: InitServerConfig;
  /** Dossier des données (userData) : cache de l'enveloppe et refus du serveur. */
  readonly directory: string;
  /** Requête HTTP, après la décision de la passerelle réseau. */
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly now?: () => Date;
  /** Jeton d'accès de l'utilisateur connecté, s'il y en a un. */
  readonly accessToken?: () => string | undefined;
  /** Rafraîchit le jeton d'accès ; appelé une fois sur `401`. */
  readonly refreshAccessToken?: () => Promise<void>;
}

/** Texte brut, sans caractère de contrôle, 300 caractères au plus. */
export function plainDenial(text: string): string {
  const cleaned = Array.from(text)
    .map((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code < 0x20 || code === 0x7f ? " " : char;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, MAX_DENIAL_LENGTH) || "Accès à Jarvis refusé par l'agence.";
}

export class InitClient {
  private readonly cachePath: string;
  private readonly denialPath: string;
  private readonly now: () => Date;

  constructor(private readonly options: InitClientOptions) {
    this.cachePath = join(options.directory, INIT_CACHE_FILE);
    this.denialPath = join(options.directory, INIT_DENIAL_FILE);
    this.now = options.now ?? (() => new Date());
  }

  /** La dernière enveloppe valide, revérifiée ; `expired` si sa date d'expiration est passée. */
  readCache(): CachedInitConfig | undefined {
    let envelope: unknown;
    try {
      envelope = JSON.parse(readFileSync(this.cachePath, "utf8"));
    } catch {
      return undefined;
    }
    const keys = this.options.server.publicKeys;
    try {
      return { bundle: openInitEnvelope(envelope, keys, this.now()), expired: false };
    } catch (error) {
      if (!/expiré/.test((error as Error).message)) return undefined;
    }
    // Expirée mais bien signée : gardée pour If-None-Match et pour dire de quand elle date.
    try {
      const payload = JSON.parse(
        Buffer.from((envelope as { payload: string }).payload, "base64").toString("utf8"),
      ) as { issuedAt?: unknown };
      const issuedAt = Date.parse(String(payload.issuedAt));
      const bundle = openInitEnvelope(envelope, keys, new Date(issuedAt));
      return { bundle, expired: true };
    } catch {
      return undefined;
    }
  }

  /** Le message du dernier refus (`403`), jusqu'à la prochaine réponse favorable. */
  readDenial(): string | undefined {
    try {
      const raw = JSON.parse(readFileSync(this.denialPath, "utf8")) as { message?: unknown };
      return typeof raw.message === "string" ? plainDenial(raw.message) : undefined;
    } catch {
      return undefined;
    }
  }

  async refresh(): Promise<InitOutcome> {
    const cached = this.readCache();
    try {
      let token = this.options.accessToken?.();
      let response = await this.request(cached, token);
      if (response.status === 401 && token) {
        // Jeton expiré : un rafraîchissement, puis l'appel anonyme.
        await this.options.refreshAccessToken?.().catch(() => undefined);
        const fresh = this.options.accessToken?.();
        token = fresh && fresh !== token ? fresh : undefined;
        response = await this.request(cached, token);
        if (response.status === 401 && token) response = await this.request(cached, undefined);
      }
      if (response.status === 304) {
        if (!cached) fail("304 sans configuration en cache");
        this.clearDenial();
        return { kind: "unchanged" };
      }
      if (response.status === 403) {
        const message = plainDenial(await readLimited(response, 4096));
        this.writeFile(this.denialPath, JSON.stringify({ message }));
        return { kind: "denied", message };
      }
      if (!response.ok) fail(`HTTP ${response.status}`);
      const envelope: unknown = JSON.parse(await readLimited(response, MAX_ENVELOPE_BYTES));
      const bundle = openInitEnvelope(envelope, this.options.server.publicKeys, this.now());
      this.clearDenial();
      if (cached) {
        const previous = Date.parse(cached.bundle.issuedAt);
        const next = Date.parse(bundle.issuedAt);
        if (next < previous) {
          fail(
            `bundle émis le ${bundle.issuedAt}, plus ancien que celui en cache (${cached.bundle.issuedAt}) : retour arrière refusé`,
          );
        }
        if (next === previous && !cached.expired) return { kind: "unchanged" };
      }
      this.writeFile(this.cachePath, JSON.stringify(envelope));
      return { kind: "updated", bundle };
    } catch (error) {
      return { kind: "failed", error: error instanceof Error ? error.message : String(error) };
    }
  }

  private request(cached: CachedInitConfig | undefined, token: string | undefined) {
    // Rien du poste : ni version, ni plateforme, ni identifiant (contrat, docs/api-initialisation.md).
    const headers: Record<string, string> = { accept: "application/json", "user-agent": "Jarvis" };
    if (cached) headers["if-none-match"] = `"${cached.bundle.issuedAt}"`;
    if (token) headers.authorization = `Bearer ${token}`;
    return this.options.fetch(this.options.server.url, {
      method: "GET",
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(INIT_TIMEOUT_MS),
    });
  }

  private clearDenial(): void {
    rmSync(this.denialPath, { force: true });
  }

  private writeFile(path: string, text: string): void {
    mkdirSync(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.tmp`;
    writeFileSync(temporary, text, { mode: 0o600 });
    renameSync(temporary, path);
  }
}

async function readLimited(response: Response, maxBytes: number): Promise<string> {
  const text = await response.text();
  if (Buffer.byteLength(text) > maxBytes) fail(`réponse de plus de ${maxBytes} octets`);
  return text;
}

/** Attente avant le prochain appel : 6 h après un succès, de 1 min à 6 h après des échecs. */
export function nextInitDelay(consecutiveFailures: number): number {
  if (consecutiveFailures <= 0) return INIT_REFRESH_MS;
  return Math.min(INIT_REFRESH_MS, 60_000 * 2 ** (consecutiveFailures - 1));
}

/**
 * Politique réseau avec un serveur d'initialisation : son hôte reste joignable quelle que soit la
 * configuration ; en mode restreint (configuration expirée ou absente), ni Internet ni les hôtes
 * ouverts par l'utilisateur, l'intranet seul au plus.
 */
export function initNetworkPolicy(
  policy: NetworkPolicy,
  serverUrl: string,
  restricted: boolean,
): NetworkPolicy {
  const host = new URL(serverUrl).host;
  const base: NetworkPolicy =
    restricted && policy.mode === "open" ? { mode: "intranet", hosts: [] } : policy;
  switch (base.mode) {
    case "open":
      return base;
    case "deny-all":
      return { mode: "allowlist", hosts: [host] };
    default:
      return {
        mode: base.mode,
        hosts: base.hosts.includes(host) ? base.hosts : [...base.hosts, host],
      };
  }
}

/** Ce qu'un nouveau bundle ne peut changer qu'au prochain démarrage. */
const STARTUP_FIELDS = [
  "llm",
  "auth",
  "models",
  "audit",
  "updates",
  "sandbox",
  "traces",
  "packages",
  "knowledge",
] as const;

export function startupFieldsChanged(
  previous: ManagedConfigBundle | undefined,
  next: ManagedConfigBundle,
): readonly string[] {
  // An empty list is the same as no list: nothing to install, nothing to read.
  const value = (
    bundle: ManagedConfigBundle | undefined,
    field: (typeof STARTUP_FIELDS)[number],
  ) => {
    const raw: unknown = bundle?.[field];
    return Array.isArray(raw) && raw.length === 0 ? undefined : JSON.stringify(raw);
  };
  return STARTUP_FIELDS.filter((field) => value(previous, field) !== value(next, field));
}
