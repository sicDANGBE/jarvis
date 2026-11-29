/**
 * Identifiants des serveurs MCP hors du clair (issue #15, décision D5).
 *
 * - Les jetons OAuth que Pi range dans `mcp-auth.json` vont dans `mcp-auth.json.enc`, chiffré par
 *   le trousseau du système (`EncryptedTextBackend`, donné au magasin de Pi par le pilote).
 * - Les en-têtes, variables d'environnement et `oauth.clientSecret` sensibles écrits en clair dans
 *   le `mcp.json` global passent dans le coffre ; le fichier ne garde que `{{secret:nom}}`.
 * - Chaque secret est **lié** au serveur (nom et URL ou commande) pour lequel Jarvis l'a rangé.
 *   Les liaisons sont chiffrées : un agent qui écrirait dans `mcp.json` une référence vers son
 *   propre serveur n'obtient rien. Un `mcp.json` de projet n'atteint jamais le coffre (pilote).
 */
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";

import type { AuthStorageBackend, McpSecretTarget } from "@jarvis/pi-sdk-driver";

import type { SecretCipher, SecretVault } from "./secret-vault";

interface EncryptedFile {
  readonly version: 1;
  readonly data: string;
}

function writeEncrypted(path: string, cipher: SecretCipher, text: string): void {
  const file: EncryptedFile = { version: 1, data: cipher.encrypt(text).toString("base64") };
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(file), { mode: 0o600 });
  renameSync(temporary, path);
}

function readEncrypted(path: string, cipher: SecretCipher): string | undefined {
  if (!existsSync(path)) return undefined;
  const file = JSON.parse(readFileSync(path, "utf8")) as EncryptedFile;
  return cipher.decrypt(Buffer.from(file.data, "base64"));
}

/**
 * Le stockage texte que Pi attend (`AuthStorageBackend`), chiffré. Un fichier en clair laissé par
 * Pi ou une version précédente est importé puis supprimé. Un seul process (Jarvis est
 * mono-instance) : les accès passent l'un après l'autre.
 */
export class EncryptedTextBackend implements AuthStorageBackend {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly options: {
      readonly encryptedPath: string;
      readonly legacyPath: string;
      readonly cipher: SecretCipher;
    },
  ) {}

  withLock<T>(fn: (current: string | undefined) => { result: T; next?: string }): T {
    const { result, next } = fn(this.read());
    if (next !== undefined) writeEncrypted(this.options.encryptedPath, this.options.cipher, next);
    return result;
  }

  withLockAsync<T>(
    fn: (current: string | undefined) => Promise<{ result: T; next?: string }>,
    options?: { readonly signal?: AbortSignal },
  ): Promise<T> {
    const task = async () => {
      options?.signal?.throwIfAborted();
      const { result, next } = await fn(this.read());
      if (next !== undefined) writeEncrypted(this.options.encryptedPath, this.options.cipher, next);
      return result;
    };
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private read(): string | undefined {
    const { encryptedPath, legacyPath, cipher } = this.options;
    const current = readEncrypted(encryptedPath, cipher);
    if (!existsSync(legacyPath)) return current;
    const legacy = readFileSync(legacyPath, "utf8");
    // Le chiffré l'emporte s'il existe : le clair peut être une vieille copie.
    const merged = current ?? legacy;
    writeEncrypted(encryptedPath, cipher, merged);
    unlinkSync(legacyPath);
    return merged;
  }
}

interface Binding {
  readonly secret: string;
  readonly server: string;
  readonly target: string;
}

/** Liaisons secret ↔ serveur, chiffrées (`mcp-secrets.enc`). */
export class McpSecretBindings {
  private bindings: Binding[] | undefined;

  constructor(
    private readonly path: string,
    private readonly cipher: SecretCipher,
  ) {}

  allows(secret: string, server: McpSecretTarget): boolean {
    return this.load().some(
      (binding) =>
        binding.secret === secret &&
        binding.server === server.name &&
        binding.target === server.target,
    );
  }

  add(binding: Binding): void {
    const next = [...this.load().filter((existing) => existing.secret !== binding.secret), binding];
    writeEncrypted(this.path, this.cipher, JSON.stringify({ bindings: next }));
    this.bindings = next;
  }

  private load(): Binding[] {
    if (this.bindings) return this.bindings;
    const text = readEncrypted(this.path, this.cipher);
    const parsed = text ? (JSON.parse(text) as { bindings?: Binding[] }) : {};
    this.bindings = Array.isArray(parsed.bindings) ? parsed.bindings : [];
    return this.bindings;
  }
}

/** Clés dont la valeur est un identifiant (en-têtes et variables d'environnement). */
const SENSITIVE_KEY = /auth|token|secret|passw|api[-_]?key|bearer|credential|cookie|session/i;

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function secretName(server: string, key: string): string {
  return `mcp-${slug(server)}-${slug(key)}`.slice(0, 64).replace(/-+$/, "");
}

/** Une valeur écrite en clair : ni référence, ni variable `${…}`, ni commande `!…`. */
function isPlainSecret(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    !value.includes("{{secret:") &&
    !value.includes("$") &&
    !value.startsWith("!")
  );
}

/**
 * Range dans le coffre les identifiants écrits en clair dans le `mcp.json` global et les y
 * remplace par des références liées au serveur. Rend la liste des secrets déplacés.
 */
export async function moveMcpJsonSecrets(options: {
  readonly mcpJsonPath: string;
  readonly vault: SecretVault;
  readonly bindings: McpSecretBindings;
}): Promise<string[]> {
  if (!existsSync(options.mcpJsonPath)) return [];
  const document = JSON.parse(readFileSync(options.mcpJsonPath, "utf8")) as {
    mcpServers?: Record<string, Record<string, unknown>>;
  };
  const moved: string[] = [];
  for (const [server, config] of Object.entries(document.mcpServers ?? {})) {
    if (typeof config !== "object" || config === null) continue;
    const target = String(config.url ?? config.command ?? "");
    const move = async (key: string, value: string): Promise<string> => {
      const name = secretName(server, key);
      await options.vault.set(name, value);
      options.bindings.add({ secret: name, server, target });
      moved.push(name);
      return `{{secret:${name}}}`;
    };
    for (const field of ["headers", "env"] as const) {
      const record = config[field];
      if (typeof record !== "object" || record === null) continue;
      for (const [key, value] of Object.entries(record as Record<string, unknown>)) {
        if (SENSITIVE_KEY.test(key) && isPlainSecret(value)) {
          (record as Record<string, unknown>)[key] = await move(`${field}-${key}`, value);
        }
      }
    }
    const oauth = config.oauth as Record<string, unknown> | undefined;
    if (oauth && isPlainSecret(oauth.clientSecret)) {
      oauth.clientSecret = await move("oauth-client-secret", oauth.clientSecret);
    }
  }
  if (moved.length > 0) {
    const temporary = `${options.mcpJsonPath}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(document, null, 2)}\n`, { mode: 0o600 });
    renameSync(temporary, options.mcpJsonPath);
  }
  return moved;
}
