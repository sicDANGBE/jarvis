import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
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

const systemPrompt = (request: ScriptedChatRequest) =>
  request.messages.find((message) => message.role === "system")?.content ?? "";
const lastUser = (request: ScriptedChatRequest) =>
  [...request.messages].reverse().find((message) => message.role === "user")?.content ?? "";
const lastTool = (request: ScriptedChatRequest) =>
  request.messages.at(-1)?.role === "tool" ? (request.messages.at(-1)?.content ?? "") : undefined;
const latest = (
  requests: readonly ScriptedChatRequest[],
  matches: (request: ScriptedChatRequest) => boolean,
) => [...requests].reverse().find(matches);

/** Which assistant the scripted model asks for, by the words of the user's message. */
const WANTED: readonly (readonly [string, string])[] = [
  ["compte rendu", "documents"],
  ["tableau", "tableurs"],
  ["serveur web", "serveurs"],
];

async function setRecognition(page: Page, mode: string) {
  await page.evaluate(
    (value) => window.piApp.setManagedSetting("assistants.recognition", value),
    mode,
  );
}

// Issue #93: an assistant is called by `@name`, chosen in the selector next to the model, or
// recognised by Jarvis, which proposes it, hands over directly, or never does, per the setting.
test("assistants are called by mention, chosen in the selector, or recognised", async () => {
  test.setTimeout(240_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer((request) => {
    if (!request.toolNames.includes("read")) return { text: "Titled thread" };
    const result = lastTool(request);
    if (result !== undefined) {
      return { text: result.includes("now active") ? "Handed over" : "Answered myself" };
    }
    const wanted = WANTED.find(([words]) => lastUser(request).includes(words));
    if (wanted && request.toolNames.includes("propose_assistant")) {
      return {
        tool: "propose_assistant",
        args: { assistant: wanted[1], reason: "Cette demande relève de cet assistant." },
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
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("assistant-activation")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Activation thread");
    const composer = window.getByTestId("composer");
    const transcript = window.getByTestId("transcript");
    const selector = window.getByTestId("assistant-selector");
    const dialog = window.getByTestId("extension-dialog");

    // 1. `@` offers the assistants first; picking one and sending hands the message over.
    await composer.fill("@serv");
    const mentionMenu = window.getByTestId("mention-menu");
    await expect(mentionMenu.locator(".mention-menu__section-title").first()).toHaveText(
      "Assistants",
    );
    await mentionMenu.getByTestId("mention-assistant:serveurs").click();
    await expect(composer).toHaveValue("@serveurs ");
    await composer.pressSequentially("Vérifie le disque");
    await composer.press("Enter");
    await expect(transcript).toContainText("Plain answer", { timeout: 60_000 });
    await expect(window.getByText("Assistant: Servers").first()).toBeVisible();
    await expect(selector).toContainText("Servers");
    const mentioned = latest(server.requests, (request) =>
      lastUser(request).includes("Vérifie le disque"),
    );
    expect(lastUser(mentioned!)).not.toContain("@serveurs");
    expect(systemPrompt(mentioned!)).toContain("Assistant actif : Serveurs");
    // With an assistant active, Jarvis proposes no other one.
    expect(mentioned!.toolNames).not.toContain("propose_assistant");

    // 2. The selector switches assistant, and back to Jarvis.
    await selector.click();
    await window.getByRole("menuitemradio", { name: /Documents/ }).click();
    await expect(window.getByText("Assistant: Documents").first()).toBeVisible();
    await expect(selector).toContainText("Documents");
    await selector.click();
    await window.getByRole("menuitemradio", { name: /Jarvis/ }).click();
    await expect(window.getByText("Assistant: Documents")).toHaveCount(0);
    await expect(selector).toContainText("Jarvis");

    // 3. Propose (default): the user is asked; declining keeps Jarvis, accepting hands over.
    await composer.fill("Prépare le tableau des ventes");
    await composer.press("Enter");
    await expect(
      window.getByRole("alertdialog", { name: "Hand this request to the Spreadsheets assistant?" }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(dialog).toContainText("Cette demande relève de cet assistant.");
    await dialog.getByTestId("extension-dialog-cancel").click();
    await expect(transcript).toContainText("Answered myself", { timeout: 60_000 });
    await expect(window.getByText("Assistant: Spreadsheets")).toHaveCount(0);
    const offered = latest(server.requests, (request) =>
      lastUser(request).includes("tableau des ventes"),
    );
    expect(systemPrompt(offered!)).toContain("# Assistants de Jarvis");
    expect(systemPrompt(offered!)).toContain("- tableurs (");

    await composer.fill("Rédige le compte rendu de la réunion");
    await composer.press("Enter");
    await expect(
      window.getByRole("alertdialog", { name: "Hand this request to the Documents assistant?" }),
    ).toBeVisible({ timeout: 60_000 });
    await dialog.getByTestId("extension-dialog-confirm").click();
    await expect(transcript).toContainText("Handed over", { timeout: 60_000 });
    await expect(window.getByText("Assistant: Documents").first()).toBeVisible();
    const handed = latest(server.requests, (request) =>
      (lastTool(request) ?? "").includes("now active"),
    );
    expect(lastTool(handed!)).toContain("Assistant actif : Documents");
    // The assistant's tools apply from the very next call of the same turn.
    expect(handed!.toolNames).toContain("write");
    expect(handed!.toolNames).not.toContain("bash");

    // 4. Delegate: the assistant takes over without a question.
    await setRecognition(window, "delegate");
    await createNamedThread(window, "Delegate thread");
    await composer.fill("Le serveur web est lent");
    await composer.press("Enter");
    await expect(transcript).toContainText("Handed over", { timeout: 60_000 });
    await expect(window.getByText("Assistant: Servers").first()).toBeVisible();
    await expect(dialog).toHaveCount(0);

    // 5. Never: no catalog and no proposing tool; only the user calls an assistant.
    await setRecognition(window, "never");
    await createNamedThread(window, "Never thread");
    await composer.fill("Prépare le tableau du mois");
    await composer.press("Enter");
    await expect(transcript).toContainText("Plain answer", { timeout: 60_000 });
    const never = latest(server.requests, (request) =>
      lastUser(request).includes("tableau du mois"),
    );
    expect(never!.toolNames).not.toContain("propose_assistant");
    expect(systemPrompt(never!)).not.toContain("Assistants de Jarvis");

    // The settings show the choice, in general and per assistant.
    await window.keyboard.press(desktopShortcut(","));
    const surface = window.getByTestId("settings-surface");
    await surface.getByRole("button", { name: "Application", exact: true }).click();
    await expect(surface.getByRole("combobox", { name: "Recognition", exact: true })).toHaveValue(
      "never",
    );
    const forServers = surface.getByRole("combobox", { name: "Recognition for Servers" });
    await expect(forServers).toHaveValue("");
    await forServers.selectOption("delegate");
    await expect
      .poll(async () => readFile(join(userDataDir, "jarvis-settings.json"), "utf8"))
      .toContain("serveurs=delegate");
  } finally {
    await harness.close();
    await server.close();
  }
});
