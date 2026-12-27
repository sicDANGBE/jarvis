import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  answerMessageBoxes,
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
const system = (request: ScriptedChatRequest) =>
  request.messages
    .filter((message) => message.role === "system" || message.role === "developer")
    .map((message) => message.content)
    .join("\n");

// Promoting a lesson writes the version after the one Jarvis ships.
const promotedVersion = async () =>
  (
    JSON.parse(
      await readFile(
        join(__dirname, "..", "..", "resources", "assistants", "documents.json"),
        "utf8",
      ),
    ) as { version: number }
  ).version + 1;

// Issue #96: a reaction to a mission's report makes the assistant reflect and propose lessons;
// once the user accepts them, they enter the assistant's context. Merge and promotion included.
test("reactions fill the assistant's notebook, which the user reviews and the assistant follows", async () => {
  test.setTimeout(240_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const stepPrompts: string[] = [];
  const server = await startScriptedOpenAiServer((request) => {
    const message = lastUser(request);
    if (message.includes("<remarque_utilisateur>")) {
      return {
        text: JSON.stringify([
          { assistant: "documents", lecon: "Le titre reprend la date de la réunion." },
          { assistant: "documents", lecon: "Écrire les noms en entier." },
        ]),
      };
    }
    if (message.startsWith("Voici les leçons acceptées")) {
      return {
        text: JSON.stringify([
          { lecon: "Titre daté, noms en entier, phrases courtes.", remplace: [1, 2, 3] },
        ]),
      };
    }
    if (message.startsWith("Correction de l'utilisateur")) {
      return { text: "Compte rendu corrigé." };
    }
    if (/étape \d\/\d/.test(message)) {
      stepPrompts.push(system(request));
      return { text: `Compte rendu numéro ${stepPrompts.length}.` };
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
    initialWorkspaces: [await makeWorkspace("carnet")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    // Saving an automation asks for the user's approval (issue #84).
    await answerMessageBoxes(harness, 1);
    const window = await harness.firstWindow();
    window.on("dialog", (dialog) => {
      dialog.accept().catch(() => undefined);
    });
    await window.getByTestId("sidebar-missions").click();
    const surface = window.getByTestId("settings-surface");

    // 1. A one-step mission handed to Documents; its first run has no notebook yet.
    await surface.getByTestId("mission-new").click();
    const editor = surface.getByTestId("mission-editor");
    await editor.getByLabel("Name").fill("Compte rendu");
    await editor.getByLabel("Step 1: assistant").selectOption("documents");
    await editor.getByLabel("What to do").fill("Rédige le compte rendu.");
    await editor.getByTestId("mission-save").click();
    const dashboard = surface.getByTestId("mission-dashboard");
    await dashboard.getByTestId("mission-run-now").click();
    const runs = dashboard.locator(".mission-run");
    await expect(runs.first()).toContainText("Compte rendu numéro 1.", { timeout: 60_000 });
    expect(stepPrompts[0]).not.toContain("# Carnet");

    // 2. "Correct": the reflection proposes two lessons, reviewed under the run.
    await runs.first().getByRole("button", { name: "Correct" }).click();
    await runs
      .first()
      .getByLabel(/What is wrong/)
      .fill("Le titre est faux.");
    await runs.first().getByRole("button", { name: "Send" }).click();
    const proposed = runs.first().locator(".run-lessons");
    await expect(proposed).toContainText("Le titre reprend la date de la réunion.", {
      timeout: 60_000,
    });
    await expect(proposed.getByTestId("notebook-lesson")).toHaveCount(2);
    await proposed
      .getByTestId("notebook-lesson")
      .first()
      .getByRole("button", { name: "Accept" })
      .click();
    const second = proposed.getByTestId("notebook-lesson").nth(1);
    await second.getByRole("button", { name: "Edit" }).click();
    await second.getByLabel("Lesson").fill("Écrire les noms et prénoms en entier.");
    await second.getByRole("button", { name: "Accept" }).click();
    await expect(proposed.getByRole("button", { name: "Accept" })).toHaveCount(0);
    await expect(runs.first()).toContainText("Compte rendu corrigé.", { timeout: 60_000 });

    // 3. The next run's assistant works with its notebook.
    await dashboard.getByTestId("mission-run-now").click();
    await expect(runs.first()).toContainText("Compte rendu numéro 2.", { timeout: 60_000 });
    expect(stepPrompts[1]).toContain("# Carnet");
    expect(stepPrompts[1]).toContain("- Écrire les noms et prénoms en entier.");
    expect(stepPrompts[1]).toContain("- Le titre reprend la date de la réunion.");

    // 4. Settings › Assistants › Notebook: add, retire, restore, merge, promote.
    await window.getByRole("button", { name: "Back to app" }).click();
    await window.getByTestId("sidebar-assistants").click();
    await expect(surface.getByTestId("assistant-notebook-documents")).toHaveText("Notebook (2)");
    await surface.getByTestId("assistant-notebook-documents").click();
    const notebook = surface.getByTestId("notebook");
    await expect(notebook.getByTestId("notebook-accepted")).toContainText(
      'mission "Compte rendu", Correct',
    );
    await notebook.getByLabel("Add a lesson").fill("Faire des phrases courtes.");
    await notebook.getByTestId("notebook-add").click();
    await expect(
      notebook.getByTestId("notebook-accepted").getByTestId("notebook-lesson"),
    ).toHaveCount(3);
    await expect(notebook.getByTestId("notebook-usage")).toContainText("/ 2000 tokens");

    const added = notebook
      .getByTestId("notebook-accepted")
      .getByTestId("notebook-lesson")
      .filter({ hasText: "Faire des phrases courtes." });
    await added.getByRole("button", { name: "Retire" }).click();
    await expect(notebook.getByTestId("notebook-retired")).toContainText(
      "Faire des phrases courtes.",
    );
    await notebook.getByTestId("notebook-retired").getByRole("button", { name: "Restore" }).click();
    await expect(
      notebook.getByTestId("notebook-accepted").getByTestId("notebook-lesson"),
    ).toHaveCount(3);

    await notebook.getByTestId("notebook-merge").click();
    await expect(notebook.getByTestId("notebook-proposed")).toContainText(
      "Titre daté, noms en entier, phrases courtes.",
      { timeout: 60_000 },
    );
    await expect(notebook.getByTestId("notebook-proposed")).toContainText("merge of 3 lessons");
    await notebook.getByTestId("notebook-proposed").getByRole("button", { name: "Accept" }).click();
    await expect(
      notebook.getByTestId("notebook-accepted").getByTestId("notebook-lesson"),
    ).toHaveCount(1);
    await expect(
      notebook.getByTestId("notebook-retired").getByTestId("notebook-lesson"),
    ).toHaveCount(3);

    await notebook
      .getByTestId("notebook-accepted")
      .getByRole("button", { name: "Write into the assistant" })
      .click();
    const promoted = await promotedVersion();
    await expect(notebook.getByTestId("notebook-retired")).toContainText(
      `written into version ${promoted}`,
    );
    await expect(notebook.getByTestId("notebook-accepted")).toHaveCount(0);
    await notebook.getByRole("button", { name: "Back to the assistants" }).click();
    await expect(
      surface.getByTestId("assistant-row-documents").locator("..").locator(".."),
    ).toContainText(`version ${promoted}`);

    // 5. Everything stays on this computer, in the user's data folder.
    const saved = JSON.parse(await readFile(join(userDataDir, "notebook.json"), "utf8")) as {
      lessons: { text: string; state: string }[];
    };
    expect(saved.lessons).toHaveLength(4);
    expect(saved.lessons.every((lesson) => lesson.state === "retired")).toBe(true);
    const assistantFile = await readFile(join(userDataDir, "assistants", "documents.json"), "utf8");
    expect(assistantFile).toContain("Titre daté, noms en entier, phrases courtes.");
  } finally {
    await harness.close();
    await server.close();
  }
});
