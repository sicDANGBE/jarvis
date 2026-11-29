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
import {
  startScriptedOpenAiServer,
  type ScriptedChatRequest,
  type ScriptedReply,
} from "../helpers/scripted-openai-server";

function scriptModel(request: ScriptedChatRequest): ScriptedReply {
  if (!request.toolNames.includes("bash")) return { text: "Run thread" };
  const ask = [...request.messages].reverse().find((message) => message.role === "user");
  if (ask?.content.includes("Exit code: 3")) return { text: "The command failed with code 3." };
  return { text: "Try this:\n\n```bash\necho hello-run; exit 3\n```" };
}

// Issue #23: a shell block the agent proposed runs after confirmation in the thread's folder,
// and its exit code and output go back to the agent.
test("runs a proposed command and sends its exit code and output to the agent", async () => {
  test.setTimeout(120_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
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
    initialWorkspaces: [await makeWorkspace("run-command")],
    scrubProviderEnv: true,
    testMode: "background",
    envOverrides: { JARVIS_RUN_COMMAND_TEST_CONFIRM: "1" },
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Run thread");
    const transcript = window.getByTestId("transcript");
    await window.getByTestId("composer").fill("How do I check?");
    await window.getByTestId("composer").press("Enter");
    await expect(transcript).toContainText("Try this:");

    const block = transcript.locator(".message__code-block").last();
    await block.hover();
    await block.getByRole("button", { name: "Run this command" }).click();
    await expect(transcript).toContainText("The command failed with code 3.");

    const report = server.requests
      .flatMap((request) => request.messages)
      .find((message) => message.role === "user" && message.content.includes("Exit code: 3"));
    expect(report?.content).toContain("hello-run");
    expect(report?.content).toContain("echo hello-run; exit 3");
  } finally {
    await harness.close();
    await server.close();
  }
});
