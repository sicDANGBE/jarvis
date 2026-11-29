import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";

// Issues #26 and #52: under the composer, the context meter shows the share used once it nears
// the model's window, and offers to compact near the limit, without a hover.
test("the context meter warns near the limit and offers to compact", async () => {
  test.setTimeout(120_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer((request) =>
    request.toolNames.includes("bash")
      ? { text: "Long answer", usage: { prompt: 9_500, completion: 100 } }
      : { text: "Context thread" },
  );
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
          models: [{ id: "scripted", contextWindow: 10_000, maxTokens: 1_000 }],
        },
      },
    }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("context-alert")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Context thread");
    await window.getByTestId("composer").fill("Bonjour");
    await window.getByTestId("composer").press("Enter");
    await expect(window.getByTestId("transcript")).toContainText("Long answer");
    await expect(window.getByTestId("context-alert")).toContainText(/Context 9\d/);
    await expect(window.getByRole("button", { name: "Compact", exact: true })).toBeVisible();
  } finally {
    await harness.close();
    await server.close();
  }
});
