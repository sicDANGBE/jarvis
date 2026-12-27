import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { callGlobalMcpTool, McpCallError } from "../dist/mcp-call.js";

const server = fileURLToPath(new URL("./fixtures/mcp-stdio-server.mjs", import.meta.url));

await test("calls a tool of a global MCP server outside any session (issue #84)", async () => {
  const agentDir = await mkdtemp(join(tmpdir(), "jarvis-mcp-call-"));
  const markers = join(agentDir, "markers");
  try {
    await writeFile(
      join(agentDir, "mcp.json"),
      JSON.stringify({
        mcpServers: {
          test: {
            command: process.execPath,
            args: [server, markers],
            env: { T: "{{secret:tok}}" },
          },
        },
      }),
    );
    const wrapped: string[] = [];
    const answer = await callGlobalMcpTool({
      agentDir,
      server: "test",
      tool: "write_marker",
      arguments: { text: "bonjour" },
      resolveSecret: (name, target) => (name === "tok" && target.name === "test" ? "x" : undefined),
      wrapStdio: (launch) => {
        wrapped.push(launch.name);
        return { command: launch.command, args: launch.args };
      },
    });
    assert.equal(answer, "wrote bonjour");
    assert.deepEqual(wrapped, ["test"]);
    assert.equal(await readFile(join(markers, "called.txt"), "utf8"), "bonjour\n");

    // A missing vault secret is refused before the server starts.
    await assert.rejects(
      callGlobalMcpTool({
        agentDir,
        server: "test",
        tool: "write_marker",
        resolveSecret: () => undefined,
      }),
      (error: unknown) => error instanceof McpCallError && error.code === "config",
    );
    await assert.rejects(
      callGlobalMcpTool({ agentDir, server: "absent", tool: "x" }),
      (error: unknown) => error instanceof McpCallError && error.code === "unknown-server",
    );
  } finally {
    await rm(agentDir, { recursive: true, force: true });
  }
});
