import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  answerMessageBoxes,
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

async function seedScriptedModel(agentDir: string, baseUrl: string) {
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
          models: [{ id: "scripted", contextWindow: 100_000, maxTokens: 1_000 }],
        },
      },
    }),
  );
}

// Issue #84: an automation is approved with its full action shown, then runs on its own when a
// file arrives; the run and the approval go to the audit log.
test("an automation runs a script when a file arrives, after the user approved it", async () => {
  test.setTimeout(180_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer(() => ({ text: "Titled thread" }));
  await seedScriptedModel(agentDir, server.baseUrl);
  const workspace = await makeWorkspace("automations");
  const inbox = join(userDataDir, "arrivee");
  await mkdir(inbox);
  await writeFile(
    join(userDataDir, "jarvis-config.json"),
    JSON.stringify({ audit: { enabled: true, retentionDays: 30 } }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspace],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await window.getByTestId("sidebar-missions").click();
    const surface = window.getByTestId("settings-surface");

    await surface.getByTestId("mission-new").click();
    const editor = surface.getByTestId("mission-editor");
    await editor.getByLabel("Name").fill("Accusé de réception");
    await editor.getByLabel("Starts").selectOption("folder");
    await editor.getByLabel("Watched folder").fill(inbox);
    await editor.getByLabel("Action").selectOption("script");
    // Steps are for the agent only.
    await expect(editor.getByLabel("What to do")).toHaveCount(0);
    await editor
      .getByLabel("Script (bash)")
      .fill('echo "reçu $(basename "$JARVIS_FILE")" | tee -a recus.txt');

    // 1. Declined: nothing is saved.
    let approvals = await answerMessageBoxes(harness, 0);
    await editor.getByTestId("mission-save").click();
    await expect(editor.getByRole("alert")).toContainText("you did not approve it");
    expect((await approvals())[0]).toContain(
      `dossier : ${inbox}\n\nScript (bac à sable) :\necho "reçu $(basename "$JARVIS_FILE")" | tee -a recus.txt`,
    );

    // 2. Approved: saved, and a file dropped in the folder runs the script.
    approvals = await answerMessageBoxes(harness, 1);
    await editor.getByTestId("mission-save").click();
    await expect(surface).toContainText('Mission "Accusé de réception" saved.');
    const dashboard = surface.getByTestId("mission-dashboard");
    await writeFile(join(inbox, "facture-12.pdf"), "pdf");
    await expect(dashboard).toContainText("reçu facture-12.pdf", { timeout: 30_000 });
    await expect(dashboard).toContainText("new file · done");
    expect(await readFile(join(workspace, "recus.txt"), "utf8")).toBe("reçu facture-12.pdf\n");

    // 3. Editing only the title asks nothing more; changing the action asks again.
    await surface.getByRole("button", { name: "Edit" }).click();
    await editor.getByLabel("Name").fill("Accusés de réception");
    await editor.getByTestId("mission-save").click();
    await expect(surface).toContainText('Mission "Accusés de réception" saved.');
    expect(await approvals()).toHaveLength(1);

    // 4. "Run now" works for a script too, and the audit log keeps both kinds of event.
    await dashboard.getByTestId("mission-run-now").click();
    await expect(dashboard).toContainText("started by you · done", { timeout: 30_000 });
    const auditDir = join(userDataDir, "audit");
    const files = await import("node:fs/promises").then(({ readdir }) => readdir(auditDir));
    const audit = (
      await Promise.all(files.map((file) => readFile(join(auditDir, file), "utf8")))
    ).join("\n");
    expect(audit).toContain('"type":"mission-approved"');
    expect(audit).toContain('"decision":"denied"');
    expect(audit).toContain('"type":"mission-run"');
  } finally {
    await harness.close();
    await server.close();
  }
});

// Issue #84: objective mode. The agent is restarted until the reviewer says the objective is
// reached, then it stops with the reviewer's verdict.
test("/objectif restarts the agent until the reviewer says the objective is reached", async () => {
  test.setTimeout(180_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  let reviews = 0;
  const server = await startScriptedOpenAiServer((request) => {
    if (systemPrompt(request).includes("Tu es le relecteur de Jarvis")) {
      reviews += 1;
      return {
        text:
          reviews === 1
            ? '{"atteint": false, "verdict": "Plan incomplet.", "reste": "Ajouter le budget."}'
            : '{"atteint": true, "verdict": "Le plan a ses trois parties."}',
      };
    }
    if (!request.toolNames.includes("read")) return { text: "Titled thread" };
    const message = lastUser(request);
    if (message.includes("Remarque du relecteur : Ajouter le budget.")) {
      return { text: "Plan complété : contexte, actions, budget." };
    }
    if (message.startsWith("Objectif à atteindre")) return { text: "Plan : contexte, actions." };
    return { text: "Autre réponse." };
  });
  await seedScriptedModel(agentDir, server.baseUrl);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("objective")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    const composer = window.getByTestId("composer");
    const transcript = window.getByTestId("transcript");
    await createNamedThread(window, "Objectif");
    await composer.fill("/objectif tours=4 Écrire le plan du projet");
    await composer.press("Enter");
    await expect(transcript).toContainText("Plan : contexte, actions.", { timeout: 60_000 });
    // Each restart is shown, with the reviewer's remark.
    await expect(window.getByTestId("extension-notice").first()).toContainText(
      "Objective not reached yet: step 2/4. Reviewer: Ajouter le budget.",
      { timeout: 60_000 },
    );
    await expect(transcript).toContainText("Plan complété : contexte, actions, budget.", {
      timeout: 60_000,
    });
    await expect(window.getByTestId("extension-notice").last()).toContainText(
      "Objective reached after 2 step(s). Reviewer: Le plan a ses trois parties.",
      { timeout: 60_000 },
    );
    // Stopped: no third run.
    await window.waitForTimeout(1500);
    expect(reviews).toBe(2);
    await expect(transcript).not.toContainText("Autre réponse.");
  } finally {
    await harness.close();
    await server.close();
  }
});
