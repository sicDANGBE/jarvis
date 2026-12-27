import { writeFile } from "node:fs/promises";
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
import {
  startScriptedOpenAiServer,
  type ScriptedChatRequest,
} from "../helpers/scripted-openai-server";

const MODELE = resolve(__dirname, "../../../../examples/packages/modele");
const lastUser = (request: ScriptedChatRequest) =>
  [...request.messages].reverse().find((message) => message.role === "user")?.content ?? "";

// Issue #33: the agency validates the tools (a tool outside its list never reaches the agent) and
// offers tool packages that any user installs in one click.
test("agency tools: unvalidated tools are withdrawn, offered tools install in one click", async () => {
  test.setTimeout(150_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer((request) => {
    const asked = lastUser(request);
    const last = request.messages.at(-1);
    if (asked.includes("Lance la commande")) {
      if (last?.role === "tool") return { text: `Outil : ${last.content}` };
      // The model tries bash although it was not offered: it must not run.
      return { tool: "bash", args: { command: "echo jamais-execute-77" } };
    }
    return { text: "Outils agence" };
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
          models: [{ id: "scripted" }],
        },
      },
    }),
  );
  await writeFile(
    join(userDataDir, "jarvis-config.json"),
    JSON.stringify({
      tools: {
        allowed: ["read", "write", "edit"],
        suggested: [
          {
            id: "jarvis-paquet-modele",
            label: { fr: "Paquet modèle", en: "Sample package" },
            description: { fr: "L'exemple de l'agence.", en: "The agency's sample." },
            source: { kind: "folder", path: MODELE },
          },
        ],
      },
    }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("agency-tools")],
    scrubProviderEnv: true,
    testMode: "background",
    envOverrides: { JARVIS_TEST_USER_ROLE: "user" },
  });
  try {
    const window = await harness.firstWindow();

    // 1. The agent never receives bash, and a call to it does not run.
    await createNamedThread(window, "Outils agence");
    await window.getByTestId("composer").fill("Lance la commande");
    await window.getByTestId("composer").press("Enter");
    await expect(window.getByTestId("transcript")).toContainText("Outil :", { timeout: 60_000 });
    await expect(window.getByTestId("transcript")).not.toContainText("Outil : jamais-execute-77");
    const turn = server.requests.find((request) => lastUser(request) === "Lance la commande")!;
    expect(turn.toolNames).toEqual(expect.arrayContaining(["read", "write", "edit"]));
    expect(turn.toolNames).not.toContain("bash");
    expect(turn.toolNames.every((name) => ["read", "write", "edit"].includes(name))).toBe(true);

    // 2. Settings › Application says so.
    await window.keyboard.press(desktopShortcut(","));
    const surface = window.getByTestId("settings-surface");
    await surface.getByRole("button", { name: "Application", exact: true }).click();
    const bashRow = surface.locator(".settings-row", { hasText: /^bash/ }).first();
    await expect(bashRow.getByTestId("tool-state")).toHaveText("Not validated by the agency");
    const readRow = surface.locator(".settings-row", { hasText: /^read/ }).first();
    await expect(readRow.getByTestId("tool-state")).toHaveText("Available");

    // 3. An ordinary user sees the Packages page with the agency's offer only, and installs it.
    await surface.getByRole("button", { name: "Packages", exact: true }).click();
    await expect(surface.getByText("Offered by the agency")).toBeVisible();
    await expect(surface.getByText("Sample package")).toBeVisible();
    await expect(surface.getByText("Installed", { exact: true })).toHaveCount(0);
    await surface.getByTestId("install-suggested").click();
    await expect(surface.getByText("Installed (1.0.0)")).toBeVisible({ timeout: 30_000 });
  } finally {
    await harness.close();
    await server.close();
  }
});
