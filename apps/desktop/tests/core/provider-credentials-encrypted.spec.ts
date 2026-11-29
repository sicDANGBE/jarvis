import { readdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import { startScriptedMcpServer } from "../helpers/scripted-mcp-server";
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";

const ENDPOINT_KEY = "sk-endpoint-5f4e3d2c1b";
const PROVIDER_KEY = "sk-provider-a1b2c3d4e5";
const NEW_ENDPOINT_KEY = "sk-new-endpoint-0a9b8c7d";

async function agentFilesContaining(dir: string, needle: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    if ((await readFile(file, "utf8").catch(() => "")).includes(needle)) found.push(file);
  }
  return found;
}

// Issue #15: provider keys leave the agent directory for the keyring-encrypted store, and the
// providers keep working.
test("keeps provider keys encrypted and still uses them", async () => {
  test.setTimeout(120_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer(() => ({ text: "Réponse chiffrée OK" }));
  await seedAgentDir(agentDir, {
    withOpenAiAuth: false,
    withDefaultModel: false,
    enabledModels: ["scripted-test/scripted"],
  });
  await writeFile(
    join(agentDir, "auth.json"),
    JSON.stringify({ "other-provider": { type: "api_key", key: PROVIDER_KEY } }),
  );
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({
      defaultProvider: "scripted-test",
      defaultModel: "scripted",
      enabledModels: ["scripted-test/scripted"],
    }),
  );
  await writeFile(
    join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        "scripted-test": {
          baseUrl: server.baseUrl,
          api: "openai-completions",
          apiKey: ENDPOINT_KEY,
          models: [{ id: "scripted" }],
        },
      },
    }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("encrypted-keys")],
    scrubProviderEnv: true,
    testMode: "background",
    envOverrides: { JARVIS_VAULT_TEST_CIPHER: "1" },
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Keys thread");
    await window.getByTestId("composer").fill("Bonjour");
    await window.getByTestId("composer").press("Enter");
    await expect(window.getByTestId("transcript")).toContainText("Réponse chiffrée OK");

    // The endpoint received its key, read from the encrypted store.
    expect(server.requests.map((request) => request.authorization)).toContain(
      `Bearer ${ENDPOINT_KEY}`,
    );
    // No key is left in clear anywhere in the agent directory.
    expect(existsSync(join(agentDir, "auth.json"))).toBe(false);
    expect(existsSync(join(agentDir, "auth.json.enc"))).toBe(true);
    expect(await agentFilesContaining(agentDir, ENDPOINT_KEY)).toEqual([]);
    expect(await agentFilesContaining(agentDir, PROVIDER_KEY)).toEqual([]);

    // A custom endpoint saved from the app keeps its key in the store, not in models.json.
    const listed = await window.evaluate(async (key) => {
      const app = globalThis.window.piApp;
      if (!app) throw new Error("piApp IPC bridge is unavailable");
      const state = await app.getState();
      const workspaceId = state.selectedWorkspaceId;
      if (!workspaceId) throw new Error("No selected workspace");
      await app.setCustomProvider(workspaceId, {
        providerId: "intranet-llm",
        baseUrl: "http://10.1.2.3:4000/v1",
        apiKey: key,
        models: [{ id: "local-model" }],
      });
      return app.listCustomProviders();
    }, NEW_ENDPOINT_KEY);
    expect(listed.find((entry) => entry.providerId === "intranet-llm")?.apiKey).toBe(
      NEW_ENDPOINT_KEY,
    );
    expect(await readFile(join(agentDir, "models.json"), "utf8")).toContain("intranet-llm");
    expect(await agentFilesContaining(agentDir, NEW_ENDPOINT_KEY)).toEqual([]);
  } finally {
    await harness.close();
    await server.close();
  }
});

// Issue #15: an MCP server's key typed in mcp.json moves to the vault, bound to that server;
// the server still receives it, and no key is left in clear in the agent directory.
test("moves MCP keys to the vault and still sends them to their server", async () => {
  test.setTimeout(120_000);
  const MCP_KEY = "mcp-key-7e6d5c4b3a";
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const mcp = await startScriptedMcpServer({ expectedAuthorization: `Bearer ${MCP_KEY}` });
  await seedAgentDir(agentDir, { withOpenAiAuth: false, withDefaultModel: false });
  await writeFile(
    join(agentDir, "mcp.json"),
    JSON.stringify({
      mcpServers: {
        docs: { url: mcp.url, headers: { Authorization: `Bearer ${MCP_KEY}` }, exposure: "direct" },
      },
    }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("mcp-keys")],
    scrubProviderEnv: true,
    testMode: "background",
    envOverrides: { JARVIS_VAULT_TEST_CIPHER: "1" },
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "MCP thread");
    // The session's MCP extension connects with the key read from the vault.
    await expect.poll(() => mcp.methods).toContain("tools/list");
    expect(mcp.authorizations).toContain(`Bearer ${MCP_KEY}`);
    const config = await readFile(join(agentDir, "mcp.json"), "utf8");
    expect(config).toContain("{{secret:mcp-docs-headers-authorization}}");
    expect(await agentFilesContaining(agentDir, MCP_KEY)).toEqual([]);
  } finally {
    await harness.close();
    await mcp.close();
  }
});
