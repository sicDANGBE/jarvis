/**
 * One call to a tool of a **global** MCP server, outside any session (issue #84: automations
 * started by an MCP event). The server is read and launched exactly as pi does it, with pi's own
 * config loader and transport factory, the vault's secrets and the sandbox wrapper of the session
 * path. A project's `mcp.json` is never used; OAuth servers are not supported here.
 */
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { McpClient, type CallToolResult, type McpTransport } from "@earendil-works/pi-mcp";

import {
  withVaultSecrets,
  withWrappedStdio,
  type McpSecretOptions,
  type McpSecretTarget,
} from "./mcp-secrets.js";

interface LoadedServer {
  readonly name: string;
  readonly scope?: string;
  readonly config: Record<string, unknown>;
}

interface LoadedConfig {
  readonly servers: readonly LoadedServer[];
  readonly errors: string[];
}

async function piInternal<T>(path: string): Promise<T> {
  const entry = import.meta.resolve("@earendil-works/pi-coding-agent");
  return (await import(new URL(path, entry).href)) as T;
}

export class McpCallError extends Error {
  constructor(
    readonly code: "unknown-server" | "config" | "tool-error",
    message: string,
  ) {
    super(message);
  }
}

export interface McpToolCall {
  readonly server: string;
  readonly tool: string;
  readonly arguments?: Readonly<Record<string, unknown>>;
  readonly resolveSecret?: (name: string, server: McpSecretTarget) => string | undefined;
  readonly wrapStdio?: McpSecretOptions["wrapStdio"];
  readonly timeoutMs?: number;
  /** Defaults to pi's agent directory. */
  readonly agentDir?: string;
}

/** The text of a tool result: text blocks joined, other blocks as JSON. */
export function mcpResultText(result: CallToolResult): string {
  const content = (result as { content?: unknown }).content;
  const blocks = Array.isArray(content) ? content : [];
  const parts = blocks.map((block: unknown) => {
    const record = block as { type?: unknown; text?: unknown };
    return record.type === "text" && typeof record.text === "string"
      ? record.text
      : JSON.stringify(block);
  });
  const structured = (result as { structuredContent?: unknown }).structuredContent;
  if (parts.length === 0 && structured !== undefined) parts.push(JSON.stringify(structured));
  return parts.join("\n");
}

export async function callGlobalMcpTool(call: McpToolCall): Promise<string> {
  const agentDir = call.agentDir ?? getAgentDir();
  const { loadMcpConfig } = await piInternal<{
    loadMcpConfig: (input: {
      agentDir: string;
      cwd: string;
      projectTrusted: boolean;
    }) => LoadedConfig;
  }>("./extensions/mcp/config.js");
  const { createDefaultTransport } = await piInternal<{
    createDefaultTransport: (entry: LoadedServer, cwd: string) => McpTransport;
  }>("./extensions/mcp/runtime.js");
  let loaded = loadMcpConfig({ agentDir, cwd: agentDir, projectTrusted: false });
  const found = loaded.servers.find(
    (server) => server.name === call.server && server.scope === "global",
  );
  if (!found || found.config.enabled === false) {
    throw new McpCallError("unknown-server", `unknown MCP server: ${call.server}`);
  }
  loaded = { servers: [found], errors: [] };
  if (call.resolveSecret) loaded = withVaultSecrets(loaded, call.resolveSecret);
  if (loaded.errors.length > 0) throw new McpCallError("config", loaded.errors.join("; "));
  if (call.wrapStdio) loaded = withWrappedStdio(loaded, agentDir, call.wrapStdio);
  const server = loaded.servers[0]!;
  const client = new McpClient({
    name: "jarvis-automation",
    version: "1",
    requestTimeoutMs: call.timeoutMs ?? 60_000,
    connectTimeoutMs: call.timeoutMs ?? 60_000,
  });
  try {
    await client.connect(createDefaultTransport(server, agentDir));
    const result = await client.callTool(call.tool, { ...(call.arguments ?? {}) });
    const text = mcpResultText(result);
    if ((result as { isError?: unknown }).isError === true) {
      throw new McpCallError("tool-error", text.slice(0, 500));
    }
    return text;
  } finally {
    await client.close().catch(() => undefined);
  }
}
