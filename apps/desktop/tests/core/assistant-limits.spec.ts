import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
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

const lastUser = (request: ScriptedChatRequest) =>
  [...request.messages].reverse().find((message) => message.role === "user")?.content ?? "";
const toolResults = (request: ScriptedChatRequest) =>
  request.messages.filter((message) => message.role === "tool").length;

// Issue #99: an assistant's technical sheet limits where it writes and what it spends. A write
// outside its folders is refused with a clear message; reaching its budget stops the turn.
test("an assistant keeps to its folders and stops at its budget", async () => {
  test.setTimeout(150_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer((request) => {
    if (!request.toolNames.includes("write")) return { text: "Limits thread" };
    const done = toolResults(request);
    if (lastUser(request).includes("note")) {
      if (done === 0) return { tool: "write", args: { path: "note.txt", content: "dehors" } };
      if (done === 1) {
        return { tool: "write", args: { path: "rapports/note.txt", content: "dedans" } };
      }
      return { text: "Note written" };
    }
    if (lastUser(request).includes("long")) {
      // A costly step: 1 200 tokens against a budget of 1 000 per turn.
      return {
        tool: "read",
        args: { path: "rapports/note.txt" },
        usage: { prompt: 800, completion: 400 },
      };
    }
    return { text: "Plain answer" };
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
  await mkdir(join(userDataDir, "assistants"), { recursive: true });
  await writeFile(
    join(userDataDir, "assistants", "rapports.json"),
    JSON.stringify({
      id: "rapports",
      version: 1,
      name: { fr: "Rapports", en: "Reports" },
      business: {
        reason: "Rédiger les rapports de l'agence.",
        mission: "Écrire les rapports dans leur dossier.",
        whenToCall: ["Rédiger un rapport"],
        outOfScope: ["Le reste"],
        instructions: "Écris dans le dossier rapports.",
        deliverables: ["Un rapport"],
        successCriteria: ["Le rapport est dans son dossier"],
      },
      technical: { folders: ["rapports"], budget: { turnTokens: 1_000 } },
    }),
  );
  const workspace = await makeWorkspace("assistant-limits");
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspace],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Limits thread");
    const composer = window.getByTestId("composer");
    const transcript = window.getByTestId("transcript");

    await composer.fill("/assistant rapports");
    await composer.press("Enter");
    await expect(window.getByText("Assistant: Reports").first()).toBeVisible();

    // Outside its folder: refused, with a message the model (and the user) can read.
    await composer.fill("Write the note");
    await composer.press("Enter");
    await expect(transcript).toContainText("Note written", { timeout: 60_000 });
    const afterRefusal = server.requests.find(
      (request) => lastUser(request).includes("note") && toolResults(request) === 1,
    );
    expect(afterRefusal?.messages.at(-1)?.content).toContain(
      "The Reports assistant may only write in its folders",
    );
    await expect(stat(join(workspace, "note.txt"))).rejects.toThrow();
    expect(await readFile(join(workspace, "rapports", "note.txt"), "utf8")).toBe("dedans");

    // Its budget: the costly step stops the turn, and Jarvis says why.
    await composer.fill("A long task");
    await composer.press("Enter");
    await expect(
      window.getByText("The Reports assistant reached its budget (1000 tokens per turn)").first(),
    ).toBeVisible({ timeout: 60_000 });
    await window.waitForTimeout(2_000);
    const longRequests = server.requests.filter((request) => lastUser(request).includes("long"));
    expect(longRequests).toHaveLength(1);
  } finally {
    await harness.close();
    await server.close();
  }
});
