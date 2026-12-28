/**
 * Catalogue de serveurs MCP de l'agence (issue #34, décision D13).
 *
 * La configuration de l'agence liste des serveurs prêts à l'emploi (`mcpServers`). Tout
 * utilisateur en installe un en un clic dans Réglages › Paquets : Jarvis l'écrit dans le
 * `mcp.json` global. Les identifiants qu'il demande sont saisis une fois, rangés dans le coffre et
 * liés à ce serveur (nom et URL ou commande) ; le fichier ne garde que `{{secret:nom}}`.
 */
import type { NewMcpServer } from "@jarvis/pi-sdk-driver";

import type { McpCatalogSecret, McpCatalogView } from "../../contracts/mcp-catalog";
import type { LocalizedText } from "../../contracts/packages";

export interface McpCatalogEntry {
  readonly id: string;
  readonly label: LocalizedText;
  readonly description?: LocalizedText;
  readonly server:
    | { readonly url: string; readonly headers?: Readonly<Record<string, string>> }
    | {
        readonly command: string;
        readonly args?: readonly string[];
        readonly env?: Readonly<Record<string, string>>;
      };
  readonly secrets: readonly McpCatalogSecret[];
}

const SERVER_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SECRET_NAME = /^[A-Za-z0-9_.-]{1,64}$/;
const SECRET_REFERENCE = /\{\{secret:([^}]*)\}\}/g;
const KEY = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;

function fail(message: string): never {
  throw new Error(`Configuration agence invalide : ${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, field: string): LocalizedText {
  const ok = (item: unknown) =>
    typeof item === "string" && item.trim() !== "" && item.length <= 500;
  if (ok(value)) return value as string;
  if (isRecord(value) && ok(value.fr) && (value.en === undefined || ok(value.en))) {
    return value.en === undefined
      ? { fr: value.fr as string }
      : { fr: value.fr as string, en: value.en as string };
  }
  fail(`${field} : texte ou { fr, en } de 500 caractères au plus`);
}

/** Headers or env: plain values, or references to the entry's declared secrets only. */
function values(
  value: unknown,
  field: string,
  declared: ReadonlySet<string>,
): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) fail(`${field} doit être un objet`);
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!KEY.test(key)) fail(`${field} : nom invalide « ${key} »`);
    if (typeof item !== "string" || item.length > 2000) fail(`${field}.${key} : texte attendu`);
    for (const [, name] of item.matchAll(SECRET_REFERENCE)) {
      if (!declared.has(name ?? "")) {
        fail(`${field}.${key} cite le secret « ${name} », absent de « secrets »`);
      }
    }
    result[key] = item;
  }
  return result;
}

/** Bloc `mcpServers` : 50 serveurs au plus, identifiants uniques, secrets déclarés. */
export function parseMcpCatalog(raw: unknown): McpCatalogEntry[] {
  if (!Array.isArray(raw) || raw.length > 50) fail("mcpServers : liste de 50 serveurs au plus");
  const ids = new Set<string>();
  // A vault secret is bound to one server: two servers cannot share one.
  const secretOwners = new Map<string, string>();
  return raw.map((entry: unknown, index): McpCatalogEntry => {
    const at = `mcpServers[${index}]`;
    if (!isRecord(entry)) fail(`${at} doit être un objet`);
    if (typeof entry.id !== "string" || !SERVER_ID.test(entry.id)) {
      fail(`${at}.id : lettres, chiffres, « _ » et « - »`);
    }
    // pi treats "-" and "_" alike in server names.
    const namespace = entry.id.replace(/-/g, "_");
    if (ids.has(namespace)) fail(`${at}.id en double : ${entry.id}`);
    ids.add(namespace);
    const secretsRaw = entry.secrets ?? [];
    if (!Array.isArray(secretsRaw) || secretsRaw.length > 10) {
      fail(`${at}.secrets : liste de 10 secrets au plus`);
    }
    const secrets = secretsRaw.map((secret: unknown, n): McpCatalogSecret => {
      if (!isRecord(secret) || typeof secret.name !== "string" || !SECRET_NAME.test(secret.name)) {
        fail(`${at}.secrets[${n}].name : nom de secret invalide`);
      }
      const owner = secretOwners.get(secret.name);
      if (owner !== undefined) {
        fail(`${at}.secrets[${n}] : le secret « ${secret.name} » sert déjà à ${owner}`);
      }
      secretOwners.set(secret.name, String(entry.id));
      return { name: secret.name, label: text(secret.label, `${at}.secrets[${n}].label`) };
    });
    const declared = new Set(secrets.map((secret) => secret.name));
    let server: McpCatalogEntry["server"];
    if (typeof entry.url === "string") {
      let url: URL;
      try {
        url = new URL(entry.url);
      } catch {
        fail(`${at}.url invalide`);
      }
      if (url.protocol !== "https:" && url.protocol !== "http:") fail(`${at}.url : http(s)`);
      if (url.username || url.password) fail(`${at}.url : identifiants dans l'URL refusés`);
      if (entry.command !== undefined) fail(`${at} : url ou command, pas les deux`);
      const headers = values(entry.headers, `${at}.headers`, declared);
      server = { url: entry.url, ...(headers ? { headers } : {}) };
    } else if (typeof entry.command === "string" && entry.command.trim()) {
      const args = entry.args ?? [];
      if (!Array.isArray(args) || !args.every((arg) => typeof arg === "string")) {
        fail(`${at}.args : liste de chaînes`);
      }
      const env = values(entry.env, `${at}.env`, declared);
      server = {
        command: entry.command,
        ...(args.length > 0 ? { args: args as string[] } : {}),
        ...(env ? { env } : {}),
      };
    } else {
      fail(`${at} : url ou command attendu`);
    }
    return {
      id: entry.id,
      label: text(entry.label, `${at}.label`),
      ...(entry.description === undefined
        ? {}
        : { description: text(entry.description, `${at}.description`) }),
      server,
      secrets,
    };
  });
}

/** What a secret is bound to: the server's URL or command, as the driver resolves it. */
export function catalogTarget(entry: McpCatalogEntry): string {
  return "url" in entry.server ? entry.server.url : entry.server.command;
}

export interface McpCatalogHost {
  readonly catalog: () => readonly McpCatalogEntry[];
  /** Names of the servers in the global mcp.json. */
  readonly installedNames: () => Promise<readonly string[]>;
  readonly hasSecret: (name: string) => Promise<boolean>;
  readonly storeSecret: (name: string, value: string) => Promise<void>;
  readonly bindSecret: (binding: { secret: string; server: string; target: string }) => void;
  readonly addServer: (server: NewMcpServer) => Promise<void>;
  readonly removeServer: (name: string) => Promise<void>;
}

export class McpCatalog {
  constructor(private readonly host: McpCatalogHost) {}

  async list(): Promise<McpCatalogView[]> {
    const installed = new Set(await this.host.installedNames());
    return Promise.all(
      this.host.catalog().map(async (entry): Promise<McpCatalogView> => ({
        id: entry.id,
        label: entry.label,
        ...(entry.description === undefined ? {} : { description: entry.description }),
        transport: "url" in entry.server ? "http" : "stdio",
        secrets: await Promise.all(
          entry.secrets.map(async (secret) => ({
            ...secret,
            stored: await this.host.hasSecret(secret.name),
          })),
        ),
        installed: installed.has(entry.id),
      })),
    );
  }

  /** Values: the secrets typed by the user; one already in the vault may be left out. */
  async install(id: string, values: Readonly<Record<string, string>>): Promise<void> {
    const entry = this.entry(id);
    if ((await this.host.installedNames()).includes(id)) {
      throw new Error("Ce serveur est déjà installé.");
    }
    for (const secret of entry.secrets) {
      const value = values[secret.name]?.trim();
      if (value) continue;
      if (!(await this.host.hasSecret(secret.name))) {
        throw new Error(`Identifiant manquant : ${secret.name}`);
      }
    }
    for (const secret of entry.secrets) {
      const value = values[secret.name]?.trim();
      if (value) await this.host.storeSecret(secret.name, value);
      this.host.bindSecret({ secret: secret.name, server: entry.id, target: catalogTarget(entry) });
    }
    const description =
      entry.description === undefined
        ? undefined
        : typeof entry.description === "string"
          ? entry.description
          : entry.description.fr;
    await this.host.addServer({
      name: entry.id,
      ...(description ? { description } : {}),
      ...entry.server,
    });
  }

  /** Removes the server; its secrets stay in the vault, where the user manages them. */
  async remove(id: string): Promise<void> {
    this.entry(id);
    await this.host.removeServer(id);
  }

  private entry(id: string): McpCatalogEntry {
    const entry = this.host.catalog().find((candidate) => candidate.id === id);
    if (!entry) throw new Error("L'agence ne propose pas ce serveur.");
    return entry;
  }
}
