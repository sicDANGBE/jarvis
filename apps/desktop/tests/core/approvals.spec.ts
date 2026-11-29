import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";

async function seedScriptedAgent(agentDir: string, baseUrl: string) {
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
          baseUrl,
          api: "openai-completions",
          apiKey: "unused",
          models: [{ id: "scripted" }],
        },
      },
    }),
  );
}

async function send(window: Page, text: string) {
  await window.getByTestId("composer").fill(text);
  await window.getByTestId("composer").press("Enter");
}

// Issue #53: in "Ask" mode a bash call waits for the user's approval; a refusal reaches the agent
// with its reason; the mode is chosen per discussion; read-only refuses without asking.
test("approvals: ask, allow, refuse, and change the discussion's mode", async () => {
  test.setTimeout(150_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer((request) => {
    if (!request.toolNames.includes("bash")) return { text: "Approvals thread" };
    const last = request.messages.at(-1);
    if (last?.role === "tool") return { text: `Outil : ${last.content}` };
    return { tool: "bash", args: { command: "echo approuvé-42" } };
  });
  await seedScriptedAgent(agentDir, server.baseUrl);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("approvals")],
    scrubProviderEnv: true,
    testMode: "background",
    envOverrides: { JARVIS_APPROVAL_DEFAULT_MODE: "ask" },
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Approvals thread");
    await expect(window.getByTestId("approval-mode")).toHaveText("Ask");

    // Ask: a card, nothing runs before the answer; allowed once, the command runs.
    await send(window, "Lance la commande");
    const card = window.getByTestId("extension-dialog");
    await expect(card).toContainText("Allow bash?");
    await expect(card).toContainText("echo approuvé-42");
    await card.getByRole("button", { name: "Allow once" }).click();
    await expect(window.getByTestId("transcript")).toContainText("Outil : approuvé-42");

    // Refused: the agent sees why.
    await send(window, "Encore");
    await card.getByRole("button", { name: "Refuse", exact: true }).click();
    await expect(window.getByTestId("transcript")).toContainText("The user refused this action.");

    // "Always this exact command": the next identical call runs without a card.
    await send(window, "Encore une fois");
    await card.getByRole("button", { name: "Always this exact command" }).click();
    await expect(window.getByTestId("transcript")).toContainText("Outil : approuvé-42");
    await send(window, "Et encore");
    await expect(window.getByTestId("transcript").getByText("Outil : approuvé-42")).toHaveCount(2);
    await expect(card).toHaveCount(0);

    // Read only: refused without asking.
    await window.getByTestId("approval-mode").click();
    await window.getByRole("menuitemradio", { name: /Read only/ }).click();
    await expect(window.getByTestId("approval-mode")).toHaveText("Read only");
    await send(window, "Dernière");
    await expect(window.getByTestId("transcript")).toContainText("read only");
    await expect(card).toHaveCount(0);
  } finally {
    await harness.close();
    await server.close();
  }
});

// Issue #53 and D15: a mode locked by the agency is shown as such and cannot be changed.
test("approvals: the agency's locked mode cannot be changed", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer(() => ({ text: "Locked thread" }));
  await seedScriptedAgent(agentDir, server.baseUrl);
  await writeFile(
    join(userDataDir, "jarvis-config.json"),
    JSON.stringify({ approvals: { defaultMode: "read-only", locked: true } }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("approvals-locked")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Locked thread");
    const selector = window.getByTestId("approval-mode");
    await expect(selector).toHaveText("Read only");
    await expect(selector).toBeDisabled();
    await expect(selector).toHaveAttribute("title", "Set by the agency");
    // The main process refuses a change too.
    const refused = await window.evaluate(async () => {
      const app = globalThis.window.piApp;
      const state = await app!.getState();
      try {
        await app!.setApprovalMode(
          { workspaceId: state.selectedWorkspaceId!, sessionId: state.selectedSessionId! },
          "full",
        );
        return false;
      } catch {
        return true;
      }
    });
    expect(refused).toBe(true);
  } finally {
    await harness.close();
    await server.close();
  }
});
