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
} from "../helpers/scripted-openai-server";

const systemPrompt = (request: ScriptedChatRequest) =>
  request.messages.find((message) => message.role === "system")?.content ?? "";
const lastMatching = (
  requests: readonly ScriptedChatRequest[],
  matches: (request: ScriptedChatRequest) => boolean,
) => [...requests].reverse().find(matches);
const lastUser = (request: ScriptedChatRequest) =>
  [...request.messages].reverse().find((message) => message.role === "user")?.content ?? "";

// Decision D25, issue #92: an assistant applies its business sheet to the conversation, keeps to
// its tools (the others are neither offered nor run), stays visible, and leaves on /assistant off.
test("an assistant takes the conversation over, keeps to its tools, and hands it back", async () => {
  test.setTimeout(150_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer((request) => {
    if (!request.toolNames.includes("bash")) return { text: "Assistant thread" };
    const toolResult = request.messages.at(-1)?.role === "tool";
    if (lastUser(request).includes("site") && !toolResult) {
      // The model tries a tool the assistant does not use.
      return { tool: "write", args: { path: "note.txt", content: "x" } };
    }
    return { text: toolResult ? "Diagnostic done" : "Plain answer" };
  });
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
          models: [{ id: "scripted", contextWindow: 100_000, maxTokens: 1_000 }],
        },
      },
    }),
  );
  const workspace = await makeWorkspace("assistants");
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspace],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Assistant thread");
    const composer = window.getByTestId("composer");
    const transcript = window.getByTestId("transcript");

    await composer.fill("/assistant serveurs");
    await composer.press("Enter");
    await expect(window.getByText("Assistant: Servers").first()).toBeVisible();

    await composer.fill("Le site de l'agence ne répond plus");
    await composer.press("Enter");
    await expect(transcript).toContainText("Diagnostic done", { timeout: 60_000 });
    const asked = server.requests.find((request) => lastUser(request).includes("site"));
    expect(asked).toBeDefined();
    expect(systemPrompt(asked!)).toContain("Assistant actif : Serveurs");
    expect(asked!.toolNames).toEqual(expect.arrayContaining(["bash", "read", "host_command"]));
    expect(asked!.toolNames).not.toContain("write");
    expect(asked!.toolNames).not.toContain("edit");
    // The call is refused (pi no longer knows the tool; the assistant's guard backs it up), and
    // nothing reaches the disk.
    const refusal = lastMatching(
      server.requests,
      (request) => request.messages.at(-1)?.role === "tool",
    );
    expect(refusal?.messages.at(-1)?.content).toMatch(
      /Tool write not found|does not use the write tool/,
    );
    await expect(
      import("node:fs/promises").then((fs) => fs.stat(join(workspace, "note.txt"))),
    ).rejects.toThrow();

    // Back to Jarvis: its tools and prompt come back.
    await composer.fill("/assistant off");
    await composer.press("Enter");
    await expect(window.getByText("Assistant: Servers")).toHaveCount(0);
    await composer.fill("Une question simple");
    await composer.press("Enter");
    await expect(transcript).toContainText("Plain answer", { timeout: 60_000 });
    const plain = lastMatching(server.requests, (request) =>
      lastUser(request).includes("question simple"),
    );
    expect(systemPrompt(plain!)).not.toContain("Assistant actif");
    expect(plain!.toolNames).toContain("write");
  } finally {
    await harness.close();
    await server.close();
  }
});
