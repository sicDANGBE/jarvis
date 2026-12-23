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
const lastUser = (request: ScriptedChatRequest) =>
  [...request.messages].reverse().find((message) => message.role === "user")?.content ?? "";
const activeName = (request: ScriptedChatRequest) =>
  /^# Assistant actif : (.*)$/m.exec(systemPrompt(request))?.[1] ?? "aucun";

/**
 * The two assistants this lot adds, with a request each, the tools their sheet grants (an upper
 * bound: the sheet only restricts what the thread has) and those the model must receive.
 */
const NEW_ASSISTANTS = [
  {
    id: "schemas",
    fr: "Schémas",
    en: "Diagrams",
    request: "Dessine le schéma réseau de l'agence",
    tools: ["read", "write", "edit", "ls", "find", "drawio_open", "drawio_export"],
    required: ["write", "drawio_open", "drawio_export"],
  },
  {
    id: "recherche",
    fr: "Recherche documentaire",
    en: "Document research",
    request: "Prépare la synthèse du dossier client Martin",
    tools: ["read", "ls", "find", "grep", "office_open", "office_read", "ocr_read"],
    required: ["office_open", "office_read", "ocr_read"],
  },
] as const;

// Issue #97: the first lot of assistants. Each new one is called by `@id`, works under its own
// sheet and tools, and its shipped test set runs in the workshop.
test("the first lot of assistants is activated and tried in the workshop", async () => {
  test.setTimeout(300_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer((request) => {
    // Trials run without tools: answer with the active sheet, so each column is recognisable.
    if (systemPrompt(request).includes("tu n'as aucun outil")) {
      return { text: `Essai — ${activeName(request)}` };
    }
    if (!request.toolNames.includes("read")) return { text: "Titled thread" };
    return { text: `Réponse de ${activeName(request)}` };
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
    initialWorkspaces: [await makeWorkspace("assistant-first-lot")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();

    // 1. Each new assistant is called by `@id` in its own thread, with its sheet and tools only.
    for (const assistant of NEW_ASSISTANTS) {
      await createNamedThread(window, `Thread ${assistant.id}`);
      const composer = window.getByTestId("composer");
      await composer.fill(`@${assistant.id} ${assistant.request}`);
      await composer.press("Enter");
      await expect(window.getByTestId("transcript")).toContainText(`Réponse de ${assistant.fr}`, {
        timeout: 60_000,
      });
      await expect(window.getByText(`Assistant: ${assistant.en}`).first()).toBeVisible();
      await expect(window.getByTestId("assistant-selector")).toContainText(assistant.en);
      const turn = [...server.requests]
        .reverse()
        .find((request) => lastUser(request).includes(assistant.request));
      expect(systemPrompt(turn!)).toContain(`Assistant actif : ${assistant.fr}`);
      expect(lastUser(turn!)).not.toContain(`@${assistant.id}`);
      expect(turn!.toolNames).toContain("read");
      expect(turn!.toolNames).not.toContain("bash");
      expect(turn!.toolNames).not.toContain("propose_assistant");
      for (const tool of assistant.required) expect(turn!.toolNames).toContain(tool);
      for (const tool of turn!.toolNames) expect(assistant.tools).toContain(tool);
    }

    // 2. The workshop lists the whole lot; each new assistant's test set runs case by case.
    await window.getByTestId("sidebar-assistants").click();
    const surface = window.getByTestId("settings-surface");
    for (const id of [
      "serveurs",
      "documents",
      "tableurs",
      "developpement",
      "schemas",
      "recherche",
    ]) {
      await expect(surface.getByTestId(`assistant-row-${id}`)).toBeVisible();
    }
    for (const assistant of NEW_ASSISTANTS) {
      await surface
        .getByTestId(`assistant-row-${assistant.id}`)
        .getByRole("button", { name: "Edit" })
        .click();
      const editor = surface.getByTestId("assistant-editor");
      await expect(editor.getByLabel("Name", { exact: true })).toHaveValue(assistant.fr);
      await expect(editor.getByTestId("assistant-trial")).toHaveCount(5);
      await editor.getByTestId("assistant-run-trials").click();
      const results = editor.getByTestId("assistant-trial-results");
      const rows = results.locator(".assistant-trial-results__row");
      await expect(rows).toHaveCount(5);
      for (let index = 0; index < 5; index += 1) {
        await expect(rows.nth(index)).toContainText("Expected:");
        await expect(rows.nth(index)).toContainText(`Essai — ${assistant.fr}`, {
          timeout: 60_000,
        });
      }
      await expect(results).not.toContainText("Answering…");
      await editor.getByRole("button", { name: "Close" }).click();
    }
    // The trials went to the model without any tool.
    const trials = server.requests.filter((request) =>
      systemPrompt(request).includes("tu n'as aucun outil"),
    );
    expect(trials.length).toBeGreaterThanOrEqual(10);
    for (const request of trials) expect(request.toolNames).toEqual([]);
  } finally {
    await harness.close();
    await server.close();
  }
});
