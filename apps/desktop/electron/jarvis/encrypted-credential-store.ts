/**
 * Identifiants des fournisseurs de modèles chiffrés (issue #15, décision D5).
 *
 * Pi range par défaut les clés d'API et jetons OAuth en clair dans `auth.json`. Jarvis lui donne
 * à la place ce magasin (`CredentialStore` de pi-ai), qui les garde dans `auth.json.enc`, chiffré
 * par le trousseau du système (`safeStorage`). Au premier chargement, un `auth.json` en clair
 * (copié de `~/.pi/agent` ou laissé par une version précédente) est importé puis supprimé.
 */
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";

import type { CreateModelRuntimeOptions } from "@earendil-works/pi-coding-agent";

import type { SecretCipher } from "./secret-vault";

// pi-ai's credential types, reached through pi-coding-agent (the desktop app's dependency).
type CredentialStore = NonNullable<CreateModelRuntimeOptions["credentials"]>;
type Credential = NonNullable<Awaited<ReturnType<CredentialStore["read"]>>>;
type CredentialInfo = Awaited<ReturnType<CredentialStore["list"]>>[number];
type AuthOperationOptions = NonNullable<Parameters<CredentialStore["read"]>[1]>;
type Entries = Record<string, Credential>;

interface EncryptedFile {
  readonly version: 1;
  readonly data: string;
}

function parseEntries(text: string): Entries {
  const value: unknown = JSON.parse(text);
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Identifiants illisibles");
  }
  return value as Entries;
}

export class EncryptedCredentialStore implements CredentialStore {
  private entries: Entries | undefined;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly options: {
      /** `auth.json.enc` : le fichier chiffré. */
      readonly encryptedPath: string;
      /** `auth.json` : importé puis supprimé s'il existe. */
      readonly legacyPath: string;
      readonly cipher: SecretCipher;
    },
  ) {}

  read(providerId: string, options?: AuthOperationOptions): Promise<Credential | undefined> {
    options?.signal?.throwIfAborted();
    return Promise.resolve(this.load()[providerId]);
  }

  list(options?: AuthOperationOptions): Promise<readonly CredentialInfo[]> {
    options?.signal?.throwIfAborted();
    return Promise.resolve(
      Object.entries(this.load()).map(([providerId, credential]) => ({
        providerId,
        type: credential.type,
      })),
    );
  }

  modify(
    providerId: string,
    fn: (current: Credential | undefined) => Promise<Credential | undefined>,
    options?: AuthOperationOptions,
  ): Promise<Credential | undefined> {
    return this.serialize(async () => {
      options?.signal?.throwIfAborted();
      const current = this.load()[providerId];
      const next = await fn(current);
      if (next === undefined) return current;
      this.save({ ...this.load(), [providerId]: next });
      return next;
    });
  }

  delete(providerId: string, options?: AuthOperationOptions): Promise<void> {
    return this.serialize(() => {
      options?.signal?.throwIfAborted();
      const { [providerId]: _removed, ...rest } = this.load();
      this.save(rest);
      return Promise.resolve();
    });
  }

  /** Les écritures passent l'une après l'autre (un seul process : Jarvis est mono-instance). */
  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private load(): Entries {
    if (this.entries) return this.entries;
    let entries: Entries = {};
    if (existsSync(this.options.encryptedPath)) {
      const file = JSON.parse(readFileSync(this.options.encryptedPath, "utf8")) as EncryptedFile;
      entries = parseEntries(this.options.cipher.decrypt(Buffer.from(file.data, "base64")));
    }
    if (existsSync(this.options.legacyPath)) {
      const legacy = parseEntries(readFileSync(this.options.legacyPath, "utf8") || "{}");
      // Ce qui est déjà chiffré l'emporte : le fichier en clair peut être une vieille copie.
      entries = { ...legacy, ...entries };
      this.save(entries);
      unlinkSync(this.options.legacyPath);
    }
    this.entries = entries;
    return entries;
  }

  private save(entries: Entries): void {
    const file: EncryptedFile = {
      version: 1,
      data: this.options.cipher.encrypt(JSON.stringify(entries)).toString("base64"),
    };
    const temporary = `${this.options.encryptedPath}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify(file), { mode: 0o600 });
    renameSync(temporary, this.options.encryptedPath);
    this.entries = entries;
  }
}

/** Valeur que Pi garde dans `models.json` quand la vraie clé est ailleurs. */
const PLACEHOLDER_API_KEY = "unused";

/**
 * Déplace dans le magasin chiffré chaque clé d'API écrite en clair dans `models.json` et la
 * remplace par une valeur de remplacement : Pi préfère l'identifiant stocké à la clé de
 * `models.json`. Les références `$VARIABLE` et `!commande` ne sont pas des secrets et restent.
 * Renvoie les fournisseurs déplacés.
 */
export async function moveModelsJsonKeys(
  modelsPath: string,
  store: CredentialStore,
): Promise<readonly string[]> {
  let config: { providers?: Record<string, Record<string, unknown>> };
  try {
    config = JSON.parse(readFileSync(modelsPath, "utf8")) as typeof config;
  } catch {
    return [];
  }
  const moved: string[] = [];
  for (const [providerId, provider] of Object.entries(config.providers ?? {})) {
    const key = provider.apiKey;
    if (typeof key !== "string") continue;
    const trimmed = key.trim();
    if (!trimmed || trimmed === PLACEHOLDER_API_KEY || /^[$!]/.test(trimmed)) continue;
    await store.modify(providerId, () => Promise.resolve({ type: "api_key", key: trimmed }));
    provider.apiKey = PLACEHOLDER_API_KEY;
    moved.push(providerId);
  }
  if (moved.length > 0) {
    const temporary = `${modelsPath}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
    renameSync(temporary, modelsPath);
  }
  return moved;
}
