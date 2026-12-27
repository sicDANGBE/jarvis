import { mkdir, readFile, writeFile } from "node:fs/promises";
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

// Issue #95: a mission hands regular work to a chain of assistants; each run ends with a report
// the user reacts to, and the dashboard keeps the history on this computer.
test("missions run a chain of assistants, take reactions and keep a local dashboard", async () => {
  test.setTimeout(240_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer((request) => {
    const message = lastUser(request);
    const step = /étape (\d)\/(\d)/.exec(message);
    if (message.startsWith("Correction de l'utilisateur")) {
      return { text: "Compte rendu corrigé : titre refait." };
    }
    if (step && message.includes("Consigne de l'utilisateur : Plus court.")) {
      return { text: "Compte rendu court." };
    }
    if (step && message.includes("Nouveau fichier :")) {
      return {
        text: `Compte rendu du fichier ${/Nouveau fichier : .*\/(.*)$/m.exec(message)?.[1]}.`,
      };
    }
    if (step) return { text: `Compte rendu de l'étape ${step[1]} sur ${step[2]}.` };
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
  const inbox = join(userDataDir, "inbox");
  await mkdir(inbox);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("missions")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    // Saving an automation asks for the user's approval (issue #84).
    await answerMessageBoxes(harness, 1);
    const window = await harness.firstWindow();
    await window.getByTestId("sidebar-missions").click();
    const surface = window.getByTestId("settings-surface");

    // 1. A two-step mission: Documents, then Spreadsheets, started by hand.
    await surface.getByTestId("mission-new").click();
    const editor = surface.getByTestId("mission-editor");
    await editor.getByLabel("Name").fill("Réunion du lundi");
    await editor.getByLabel("Step 1: assistant").selectOption("documents");
    await editor.getByLabel("What to do").fill("Mets au propre les notes.");
    await editor.getByRole("button", { name: "Add a step" }).click();
    await editor.getByLabel("Step 2: assistant").selectOption("tableurs");
    await editor.getByLabel("What to do").nth(1).fill("Ajoute les actions au tableau.");
    await editor.getByLabel("Expected deliverable").fill("Un compte rendu et le tableau");
    await editor.getByTestId("mission-save").click();
    await expect(surface).toContainText('Mission "Réunion du lundi" saved.');

    const dashboard = surface.getByTestId("mission-dashboard");
    await dashboard.getByTestId("mission-run-now").click();
    await expect(dashboard).toContainText("Compte rendu de l'étape 2 sur 2.", { timeout: 60_000 });
    await expect(dashboard).toContainText("started by you · done");

    // 2. In the run's thread: both assistants took their turn; the bar takes the reaction.
    await dashboard.getByRole("button", { name: "Open the thread" }).click();
    await expect(window.getByTestId("transcript")).toContainText(
      "Compte rendu de l'étape 1 sur 2.",
    );
    const bar = window.getByTestId("mission-run-bar");
    await expect(bar).toContainText('Mission "Réunion du lundi": the report is ready.');
    await bar.getByRole("button", { name: "Correct" }).click();
    await bar.getByLabel(/What is wrong/).fill("Le titre est faux.");
    await bar.getByRole("button", { name: "Send" }).click();
    await expect(window.getByTestId("transcript")).toContainText(
      "Compte rendu corrigé : titre refait.",
      { timeout: 60_000 },
    );
    await expect(bar).toContainText("the report is ready", { timeout: 30_000 });
    await bar.getByRole("button", { name: "Validate" }).click();
    await expect(bar).toContainText('Mission "Réunion du lundi": Validate.');

    // 3. Back on the dashboard: "never again" becomes a rule, "redo" starts a run with the note.
    await window.getByTestId("sidebar-missions").click();
    await surface.getByRole("button", { name: "Dashboard" }).click();
    await expect(dashboard.getByTestId("mission-stats")).toContainText("100 %");
    await dashboard.getByTestId("mission-run-now").click();
    const runs = dashboard.locator(".mission-run");
    await expect(runs.first()).toContainText("done", { timeout: 60_000 });
    await runs.first().getByRole("button", { name: "Never do this again" }).click();
    await runs
      .first()
      .getByLabel(/must never be done/)
      .fill("Ne jamais citer de noms.");
    await runs.first().getByRole("button", { name: "Send" }).click();
    await expect(dashboard.getByTestId("mission-rules")).toContainText("Ne jamais citer de noms.");
    await expect(dashboard.getByTestId("mission-stats")).toContainText("50 %");

    // 4. A folder mission: each new file starts a run that receives its path.
    await dashboard.getByRole("button", { name: "Back to the missions" }).click();
    await harness.electronApp.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = (() =>
        Promise.resolve({ canceled: false, filePaths: [folder] })) as typeof dialog.showOpenDialog;
    }, inbox);
    await surface.getByTestId("mission-new").click();
    await editor.getByLabel("Name").fill("Courrier entrant");
    await editor.getByLabel("Starts").selectOption("folder");
    await editor.getByRole("button", { name: "Choose…" }).click();
    await expect(editor.getByLabel("Watched folder")).toHaveValue(inbox);
    await editor.getByLabel("What to do").fill("Résume le fichier.");
    await editor.getByTestId("mission-save").click();
    await expect(dashboard).toContainText(`New file in ${inbox}`);
    await writeFile(join(inbox, "facture.txt"), "Facture 42");
    await expect(dashboard).toContainText("Compte rendu du fichier facture.txt.", {
      timeout: 60_000,
    });
    await expect(dashboard).toContainText("new file · done");
    await dashboard.locator(".mission-run").first().getByRole("button", { name: "Redo" }).click();
    await dashboard.getByLabel(/done differently/).fill("Plus court.");
    await dashboard.getByRole("button", { name: "Send" }).click();
    await expect(dashboard).toContainText("Compte rendu court.", { timeout: 60_000 });
    await expect(dashboard).toContainText("Redone with: Plus court.");

    // Everything is kept in the user's folder, nowhere else.
    const saved = JSON.parse(await readFile(join(userDataDir, "missions.json"), "utf8")) as {
      missions: { title: string; rules: string[] }[];
    };
    expect(saved.missions.map((mission) => mission.title)).toEqual([
      "Réunion du lundi",
      "Courrier entrant",
    ]);
    expect(saved.missions[0]?.rules).toEqual(["Ne jamais citer de noms."]);
  } finally {
    await harness.close();
    await server.close();
  }
});
