import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import { startScriptedMcpServer } from "../helpers/scripted-mcp-server";

const MODELE = resolve(__dirname, "../../../../examples/packages/modele");

async function filesContaining(dir: string, needle: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    if ((await readFile(file, "utf8").catch(() => "")).includes(needle)) found.push(file);
  }
  return found;
}

// Issue #34: the agency's MCP catalogue and plugin library, installed and removed in one click by
// an ordinary user; a server's credential is typed once and kept in the vault.
test("agency catalogue: MCP server and plugin installed and removed in one click", async () => {
  test.setTimeout(150_000);
  const TOKEN = "jeton-docs-9f8e7d6c";
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const mcp = await startScriptedMcpServer({ expectedAuthorization: `Bearer ${TOKEN}` });
  await seedAgentDir(agentDir, { withOpenAiAuth: false, withDefaultModel: false });
  await writeFile(
    join(userDataDir, "jarvis-config.json"),
    JSON.stringify({
      mcpServers: [
        {
          id: "docs",
          label: { fr: "Documentation", en: "Agency docs" },
          url: mcp.url,
          headers: { Authorization: "Bearer {{secret:docs-token}}" },
          secrets: [{ name: "docs-token", label: { fr: "Jeton", en: "Docs token" } }],
        },
      ],
      tools: {
        suggested: [
          {
            id: "jarvis-paquet-modele",
            label: { fr: "Paquet modèle", en: "Sample package" },
            source: { kind: "folder", path: MODELE },
          },
        ],
      },
    }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("mcp-catalog")],
    scrubProviderEnv: true,
    testMode: "background",
    envOverrides: { JARVIS_VAULT_TEST_CIPHER: "1", JARVIS_TEST_USER_ROLE: "user" },
  });
  try {
    const window = await harness.firstWindow();
    await window.keyboard.press(desktopShortcut(","));
    const surface = window.getByTestId("settings-surface");
    await surface.getByRole("button", { name: "Packages", exact: true }).click();

    // 1. The MCP server: the token is asked, then Install.
    const server = surface.getByTestId("mcp-catalog-server");
    await expect(server).toContainText("Agency docs");
    const install = server.getByTestId("install-mcp-server");
    await expect(install).toBeDisabled();
    await server.getByLabel("Docs token").fill(TOKEN);
    await install.click();
    await expect(server).toContainText("Installed");
    await expect(server.getByLabel("Docs token")).toHaveCount(0);
    const config = await readFile(join(agentDir, "mcp.json"), "utf8");
    expect(config).toContain("{{secret:docs-token}}");
    expect(await filesContaining(userDataDir, TOKEN)).toEqual([]);

    // A session connects with the token read from the vault.
    await window.keyboard.press("Escape");
    await createNamedThread(window, "Catalogue MCP");
    await expect.poll(() => mcp.methods, { timeout: 60_000 }).toContain("tools/list");
    expect(mcp.authorizations).toContain(`Bearer ${TOKEN}`);

    // 2. The plugin from the library.
    await window.keyboard.press(desktopShortcut(","));
    await surface.getByRole("button", { name: "Packages", exact: true }).click();
    await surface.getByTestId("install-suggested").click();
    await expect(surface.getByText("Installed (1.0.0)")).toBeVisible({ timeout: 30_000 });

    // 3. Both removed in one click; the token stays in the vault for a later installation.
    await surface.getByTestId("remove-suggested").click();
    await expect(surface.getByTestId("install-suggested")).toBeVisible({ timeout: 30_000 });
    await server.getByRole("button", { name: "Remove" }).click();
    await expect(server.getByTestId("install-mcp-server")).toBeEnabled({ timeout: 30_000 });
    expect(await readFile(join(agentDir, "mcp.json"), "utf8")).not.toContain('"docs"');
  } finally {
    await harness.close();
    await mcp.close();
  }
});
