import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import {
  startScriptedOpenAiServer,
  type ScriptedChatRequest,
  type ScriptedReply,
} from "../helpers/scripted-openai-server";

const SECRET_VALUE = "tok-9f8e7d6c5b4a";
const ASK = "Show me the deploy token.";

async function filesContaining(dir: string, needle: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    try {
      if ((await readFile(file, "utf8")).includes(needle)) found.push(file);
    } catch {
      // Unreadable files (sockets, locks) cannot hold the value.
    }
  }
  return found;
}

/** The model asks bash to print the secret by reference, then repeats what the tool returned. */
function scriptModel(request: ScriptedChatRequest): ScriptedReply {
  if (!request.toolNames.includes("bash")) return { text: "Secret thread" };
  const last = request.messages[request.messages.length - 1];
  if (last?.role === "tool") return { text: `Tool said: ${last.content}` };
  const ask = [...request.messages].reverse().find((message) => message.role === "user");
  if (ask?.content.includes(ASK)) {
    return { tool: "bash", args: { command: "echo token={{secret:deploy-token}}" } };
  }
  return { text: "ok" };
}

// Issue #14: the agent uses a vault secret by reference; the value reaches the tool only, never
// the model, the transcript or any file, and the permission is stored and can be withdrawn.
test("uses a vault secret in a tool without exposing its value", async () => {
  test.setTimeout(120_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspace = await makeWorkspace("vault-tools");
  const server = await startScriptedOpenAiServer(scriptModel);
  await seedAgentDir(agentDir, {
    withOpenAiAuth: false,
    withDefaultModel: false,
    enabledModels: ["scripted-test/scripted"],
  });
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
          apiKey: "unused",
          models: [{ id: "scripted" }],
        },
      },
    }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspace],
    scrubProviderEnv: true,
    testMode: "background",
    envOverrides: {
      JARVIS_VAULT_TEST_CIPHER: "1",
      JARVIS_SECRET_GRANT_TEST_ANSWER: "session",
    },
  });
  try {
    const window = await harness.firstWindow();
    await window.evaluate(
      (value) => globalThis.window.piApp?.setVaultSecret("deploy-token", value),
      SECRET_VALUE,
    );
    await createNamedThread(window, "Secret thread");

    const transcript = window.getByTestId("transcript");
    await window.getByTestId("composer").fill(ASK);
    await window.getByTestId("composer").press("Enter");
    await expect(transcript).toContainText("Tool said: token=[secret:deploy-token]");

    // The tool ran with the value, but the model only ever received the mask.
    const sentToModel = JSON.stringify(server.requests);
    expect(sentToModel).toContain("[secret:deploy-token]");
    expect(sentToModel).not.toContain(SECRET_VALUE);
    await expect(transcript).not.toContainText(SECRET_VALUE);
    expect(await filesContaining(userDataDir, SECRET_VALUE)).toEqual([]);
    expect(await filesContaining(workspace, SECRET_VALUE)).toEqual([]);

    // The permission for this discussion is listed and can be withdrawn.
    await window.keyboard.press(desktopShortcut(","));
    const surface = window.getByTestId("settings-surface");
    await surface.getByRole("button", { name: "Vault", exact: true }).click();
    await expect(surface).toContainText(/Discussion .+ — since/);
    await surface.getByRole("button", { name: "Withdraw the permission for deploy-token" }).click();
    await expect(surface).toContainText("No stored permission");
  } finally {
    await harness.close();
    await server.close();
  }
});
