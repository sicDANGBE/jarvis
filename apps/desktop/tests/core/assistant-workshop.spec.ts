import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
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
const userTurns = (request: ScriptedChatRequest) =>
  request.messages.filter((message) => message.role === "user").length;

const DRAFT = {
  id: "comptes-rendus",
  name: { fr: "Comptes rendus", en: "Minutes" },
  icon: "📝",
  business: {
    reason: { fr: "Mettre au propre les réunions de l'agence." },
    mission: "Transformer des notes en compte rendu.",
    whenToCall: ["Mettre au propre des notes de réunion"],
    instructions: "Décisions d'abord, puis actions avec leur responsable.",
    trials: [{ request: "Voici mes notes de lundi", expected: "Décisions puis actions" }],
  },
  technical: { tools: ["read", "write"] },
};

// Issue #94: the assistants workshop — a blank sheet or a guided interview, a test set tried side
// by side with the version in service, every version kept, and sharing as a package.
test("the workshop creates, tries, versions and shares assistants", async () => {
  test.setTimeout(240_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer((request) => {
    const system = systemPrompt(request);
    // Trials: answer with the mission the sheet gives, so each version is recognisable.
    if (system.includes("tu n'as aucun outil")) {
      return { text: `Essai — ${/^Mission : (.*)$/m.exec(system)?.[1] ?? "?"}` };
    }
    if (system.includes("Atelier d'assistants : entretien guidé")) {
      if (request.messages.at(-1)?.role === "tool") return { text: "Brouillon prêt." };
      if (userTurns(request) === 1) return { text: "À quoi doit servir cet assistant ?" };
      return { tool: "draft_assistant", args: { assistant: DRAFT } };
    }
    return { text: "Titled thread" };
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
    initialWorkspaces: [await makeWorkspace("assistant-workshop")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await window.getByTestId("sidebar-assistants").click();
    const surface = window.getByTestId("settings-surface");
    await expect(surface.getByTestId("assistant-row-serveurs")).toBeVisible();
    // Recognition (A2) lives on this page now.
    await expect(surface.getByRole("combobox", { name: "Recognition", exact: true })).toBeVisible();

    // 1. A blank sheet: the id follows the name; a trial runs without tools.
    await surface.getByTestId("assistant-new").click();
    const editor = surface.getByTestId("assistant-editor");
    await editor.getByLabel("Name", { exact: true }).fill("Notes de réunion");
    await expect(editor.getByLabel("Identifier")).toHaveValue("notes-de-reunion");
    await editor
      .getByLabel("Business reason", { exact: true })
      .fill("Mettre au propre les réunions.");
    await editor.getByLabel("Mission").fill("Première mission.");
    await editor.getByLabel("When to call it").fill("Des notes de réunion à mettre au propre");
    await editor.getByLabel("Instructions").fill("Décisions, puis actions.");
    await editor.getByRole("button", { name: "Add a case" }).click();
    await editor.getByLabel("Request 1").fill("Voici mes notes");
    await editor.getByTestId("assistant-run-trials").click();
    const results = editor.getByTestId("assistant-trial-results");
    await expect(results).toContainText("Essai — Première mission.", { timeout: 60_000 });
    // Its limits (#99): a folder and a budget, saved in the technical sheet.
    const folders = editor.getByRole("textbox", { name: "Writable folders" });
    await folders.fill("comptes-rendus");
    await folders.press("Enter");
    await editor.getByLabel("Tokens per turn").fill("5000");
    await editor.getByLabel("Cost per conversation ($)").fill("0,5");
    await editor.getByTestId("assistant-save").click();
    await expect(surface).toContainText("Notes de réunion saved as version 1.");
    const saved = JSON.parse(
      await readFile(join(userDataDir, "assistants", "notes-de-reunion.json"), "utf8"),
    ) as { technical: unknown };
    expect(saved.technical).toEqual({
      folders: ["comptes-rendus"],
      budget: { turnTokens: 5000, conversationCost: 0.5 },
    });

    // 2. A new version, tried side by side with the one in service; then back to version 1.
    await editor.getByLabel("Mission").fill("Seconde mission.");
    await editor.getByTestId("assistant-run-trials").click();
    await expect(results).toContainText("Essai — Seconde mission.", { timeout: 60_000 });
    await expect(results).toContainText("Version 1 in service");
    await expect(results).toContainText("Essai — Première mission.", { timeout: 60_000 });
    await editor.getByTestId("assistant-save").click();
    await expect(surface).toContainText("saved as version 2.");
    const history = editor.getByTestId("assistant-history");
    await expect(history.locator("li")).toHaveCount(2);
    await history.getByRole("button", { name: "Go back to this version" }).click();
    await expect(surface).toContainText("saved as version 3.");
    await expect(editor.getByLabel("Mission")).toHaveValue("Première mission.");
    await editor.getByRole("button", { name: "Close" }).click();

    // 3. Export as a package, then import a .json file.
    const archive = join(userDataDir, "export.tgz");
    const imported = join(userDataDir, "import.json");
    await writeFile(imported, JSON.stringify({ ...DRAFT, id: "importe", version: 4 }));
    await harness.electronApp.evaluate(
      ({ dialog }, paths) => {
        dialog.showSaveDialog = (() =>
          Promise.resolve({
            canceled: false,
            filePath: paths.archive,
          })) as typeof dialog.showSaveDialog;
        dialog.showOpenDialog = (() =>
          Promise.resolve({
            canceled: false,
            filePaths: [paths.imported],
          })) as typeof dialog.showOpenDialog;
      },
      { archive, imported },
    );
    await surface
      .getByTestId("assistant-row-notes-de-reunion")
      .getByRole("button", { name: "Export" })
      .click();
    await expect(surface).toContainText(`Package written: ${archive}`);
    expect(existsSync(archive)).toBe(true);
    await surface.getByRole("button", { name: "Import…" }).click();
    await expect(surface).toContainText("Imported: Minutes.");
    await expect(surface.getByTestId("assistant-row-importe")).toBeVisible();

    // 4. The guided interview: a new thread with /atelier, a question, then a draft.
    await surface.getByTestId("assistant-interview").click();
    const composer = window.getByTestId("new-thread-composer");
    await expect(composer).toHaveValue("/atelier");
    await composer.press("Enter");
    const transcript = window.getByTestId("transcript");
    await expect(transcript).toContainText("À quoi doit servir cet assistant ?", {
      timeout: 60_000,
    });
    const threadComposer = window.getByTestId("composer");
    await threadComposer.fill("Mettre au propre nos comptes rendus de réunion.");
    await threadComposer.press("Enter");
    await expect(transcript).toContainText("Brouillon prêt.", { timeout: 60_000 });
    const interview = server.requests.find((request) =>
      systemPrompt(request).includes("Atelier d'assistants : entretien guidé"),
    );
    expect(interview?.toolNames).toContain("draft_assistant");
    expect(interview?.toolNames).not.toContain("propose_assistant");

    await window.getByTestId("sidebar-assistants").click();
    const draft = surface.getByTestId("assistant-draft-comptes-rendus");
    await expect(draft).toBeVisible();
    await draft.getByRole("button", { name: "Review" }).click();
    await expect(editor.getByLabel("Name", { exact: true })).toHaveValue("Comptes rendus");
    await editor.getByTestId("assistant-save").click();
    await expect(surface).toContainText("Minutes saved as version 1.");
    await editor.getByRole("button", { name: "Close" }).click();
    await expect(surface.getByTestId("assistant-draft-comptes-rendus")).toHaveCount(0);
  } finally {
    await harness.close();
    await server.close();
  }
});
