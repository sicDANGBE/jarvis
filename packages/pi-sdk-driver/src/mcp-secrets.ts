/**
 * MCP credentials without plain text in the agent directory (issue #15, decision D5).
 *
 * pi keeps MCP OAuth tokens in `mcp-auth.json` and reads header and env values from `mcp.json`.
 * Its MCP extension takes a credential store and a config loader, so the driver hands it:
 * - pi's own `McpOAuthCredentialStore` over a backend the app provides (Jarvis encrypts it);
 * - pi's own `mcp.json` loader, then `{{secret:name}}` references in the headers, env and OAuth
 *   client secret of **global** servers replaced by the vault's values, in memory only. A project's
 *   `mcp.json` comes from a repository and could send a secret to its own server: its references
 *   are left as they are, and the server fails to connect.
 *
 * pi exports neither class from its package entry, so both are loaded from its `dist` folder,
 * next to the entry it does export. Nothing of pi is copied or changed.
 */
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";

/** pi's `AuthStorageBackend` (not exported by its entry): text in, optional new text out. */
export interface AuthStorageBackend {
  withLock<T>(fn: (current: string | undefined) => { result: T; next?: string }): T;
  withLockAsync<T>(
    fn: (current: string | undefined) => Promise<{ result: T; next?: string }>,
    options?: { readonly signal?: AbortSignal },
  ): Promise<T>;
}

/** The server a secret is resolved for: its name and its URL, or its command. */
export interface McpSecretTarget {
  readonly name: string;
  readonly target: string;
}

export interface McpSecretOptions {
  /** Where MCP OAuth state is kept instead of `mcp-auth.json`. */
  readonly credentialsBackend?: AuthStorageBackend;
  /**
   * A vault secret for one server, by name; undefined when the vault has none or the secret is
   * not bound to that server (its name and URL or command).
   */
  readonly resolveSecret?: (name: string, server: McpSecretTarget) => string | undefined;
  /** Awaited before the extension starts, e.g. to open the vault and move plain keys into it. */
  readonly ready?: () => Promise<unknown>;
}

const SECRET_REFERENCE = /\{\{secret:([A-Za-z0-9_.-]{1,64})\}\}/g;
const DOLLAR = "$";

interface LoadedConfig {
  readonly servers: readonly {
    readonly name: string;
    readonly scope?: string;
    readonly config: Record<string, unknown>;
  }[];
  readonly errors: string[];
}

async function piInternal<T>(path: string): Promise<T> {
  const entry = import.meta.resolve("@earendil-works/pi-coding-agent");
  return (await import(new URL(path, entry).href)) as T;
}

/** pi reads `$` and a leading `!` in config values; a secret's value is always a literal. */
export function escapeConfigLiteral(value: string): string {
  const escaped = value.split(DOLLAR).join(DOLLAR + DOLLAR);
  return escaped.startsWith("!") ? DOLLAR + escaped : escaped;
}

function resolveReferences(
  value: unknown,
  resolveSecret: (name: string) => string | undefined,
  missing: Set<string>,
): unknown {
  if (typeof value !== "string" || !value.includes("{{secret:")) return value;
  return value.replace(SECRET_REFERENCE, (reference, name: string) => {
    const secret = resolveSecret(name);
    if (secret === undefined) {
      missing.add(name);
      return reference;
    }
    return escapeConfigLiteral(secret);
  });
}

function resolveRecord(
  record: unknown,
  resolveSecret: (name: string) => string | undefined,
  missing: Set<string>,
): unknown {
  if (typeof record !== "object" || record === null || Array.isArray(record)) return record;
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [
      key,
      resolveReferences(value, resolveSecret, missing),
    ]),
  );
}

/** The loaded config with the vault's values in place of global servers' references. */
export function withVaultSecrets<T extends LoadedConfig>(
  loaded: T,
  resolveFor: (name: string, server: McpSecretTarget) => string | undefined,
): T {
  const errors = [...loaded.errors];
  const servers = loaded.servers.map((server) => {
    if (server.scope !== "global") return server;
    const target = String(server.config.url ?? server.config.command ?? "");
    const resolveSecret = (name: string) => resolveFor(name, { name: server.name, target });
    const missing = new Set<string>();
    const config = { ...server.config };
    if ("headers" in config) config.headers = resolveRecord(config.headers, resolveSecret, missing);
    if ("env" in config) config.env = resolveRecord(config.env, resolveSecret, missing);
    if (typeof config.oauth === "object" && config.oauth !== null) {
      const oauth = { ...(config.oauth as Record<string, unknown>) };
      oauth.clientSecret = resolveReferences(oauth.clientSecret, resolveSecret, missing);
      config.oauth = oauth;
    }
    for (const name of missing) {
      errors.push(`MCP server "${server.name}": no vault secret "${name}" for this server`);
    }
    return { ...server, config };
  });
  return { ...loaded, servers, errors };
}

export interface McpExtensionSecretOptions {
  credentials?: unknown;
  loadConfig?: (ctx: ExtensionContext) => unknown;
}

/** Options for pi's `createMcpExtension`, built once pi's own store and loader are loaded. */
export async function mcpExtensionSecretOptions(
  options: McpSecretOptions,
): Promise<McpExtensionSecretOptions> {
  await options.ready?.();
  const result: McpExtensionSecretOptions = {};
  if (options.credentialsBackend) {
    const { McpOAuthCredentialStore } = await piInternal<{
      McpOAuthCredentialStore: new (backend: AuthStorageBackend) => unknown;
    }>("./extensions/mcp/oauth.js");
    result.credentials = new McpOAuthCredentialStore(options.credentialsBackend);
  }
  const resolveSecret = options.resolveSecret;
  if (resolveSecret) {
    const { loadMcpConfig } = await piInternal<{
      loadMcpConfig: (input: {
        agentDir: string;
        cwd: string;
        projectTrusted: boolean;
      }) => LoadedConfig;
    }>("./extensions/mcp/config.js");
    result.loadConfig = (ctx) =>
      withVaultSecrets(
        loadMcpConfig({
          agentDir: getAgentDir(),
          cwd: ctx.cwd,
          projectTrusted: ctx.isProjectTrusted(),
        }),
        resolveSecret,
      );
  }
  return result;
}
