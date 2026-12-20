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
const lastTool = (request: ScriptedChatRequest) =>
  request.messages.at(-1)?.role === "tool" ? (request.messages.at(-1)?.content ?? "") : undefined;
const activeName = (request: ScriptedChatRequest) =>
  /^# Assistant actif : (.*)$/m.exec(systemPrompt(request))?.[1];

const PLAN = {
  request: "Bilan des ventes de mars, puis une note pour la direction.",
  subtasks: [
    { assistant: "tableurs", task: "Calculer le total des ventes de mars." },
    { assistant: "documents", task: "Rédiger la note pour la direction avec ce total." },
  ],
};

// Issue #98: team mode. Jarvis splits a request across assistants; each subtask runs in a child
// thread under its assistant, with that assistant's tools only; a final review, without tools,
// sends a remark back once; Jarvis then answers in the asking thread.
test("a team of assistants handles a request, each in its child thread, then a review", async () => {
  test.setTimeout(300_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer((request) => {
    const system = systemPrompt(request);
    if (system.includes("relecteur de l'équipe")) {
      return {
        text: '{"verdict":"a-reprendre","remarques":[{"sous_tache":2,"remarque":"Citer le total dans la note."}]}',
      };
    }
    const assistant = activeName(request);
    if (assistant === "Tableurs") return { text: "Rapport Tableurs : total 12 400 €." };
    if (assistant === "Documents") {
      return {
        text: lastUser(request).includes("Remarque du relecteur")
          ? "Rapport Documents corrigé : note.docx cite 12 400 €."
          : "Rapport Documents : note.docx rédigée.",
        // Slow enough to see the team's progress in the asking thread.
        delayMs: 3000,
      };
    }
    if (!request.toolNames.includes("read")) return { text: "Titled thread" };
    const result = lastTool(request);
    if (result !== undefined) {
      return {
        text: result.includes("prefers no team") ? "Answered myself" : "Synthèse de l'équipe",
      };
    }
    if (request.toolNames.includes("team_up") && /bilan/i.test(lastUser(request))) {
      return { tool: "team_up", args: PLAN };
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
    initialWorkspaces: [await makeWorkspace("assistant-team")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    const transcript = window.getByTestId("transcript");
    const composer = window.getByTestId("composer");

    // 1. Proposed by recognition: the plan is shown; declining keeps Jarvis for this thread.
    await createNamedThread(window, "Team proposal");
    await composer.fill("Fais le bilan de mars et la note");
    await composer.press("Enter");
    const dialog = window.getByTestId("extension-dialog");
    await expect(
      window.getByRole("alertdialog", { name: "Hand this request to a team of assistants?" }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(dialog).toContainText("1. Spreadsheets — Calculer le total des ventes de mars.");
    await expect(dialog).toContainText("2. Documents — Rédiger la note");
    const offered = [...server.requests]
      .reverse()
      .find((request) => lastUser(request).includes("bilan de mars"));
    expect(systemPrompt(offered!)).toContain("appelle plutôt team_up");
    await dialog.getByTestId("extension-dialog-cancel").click();
    await expect(transcript).toContainText("Answered myself", { timeout: 60_000 });
    await composer.fill("Encore un bilan ?");
    await composer.press("Enter");
    await expect(transcript).toContainText("Plain answer", { timeout: 60_000 });
    const after = [...server.requests]
      .reverse()
      .find((request) => lastUser(request).includes("Encore un bilan"));
    expect(after!.toolNames).not.toContain("team_up");

    // 2. Asked for with /equipe: no question, each subtask in a child thread under its assistant.
    await createNamedThread(window, "Team thread");
    await composer.fill("/equipe Bilan des ventes de mars et note pour la direction");
    await composer.press("Enter");
    // While it works, the tool card shows each subtask with its assistant.
    const progress = transcript.getByTestId("timeline-tool-progress");
    await expect(progress).toContainText("Team of assistants — at work", { timeout: 60_000 });
    await expect(progress).toContainText(
      "2. Documents — Rédiger la note pour la direction avec ce total. : in progress",
      { timeout: 60_000 },
    );
    await expect(progress).toContainText(
      "1. Spreadsheets — Calculer le total des ventes de mars. : done",
    );
    await window.screenshot({ path: test.info().outputPath("team-progress.png") });
    await expect(transcript).toContainText("Synthèse de l'équipe", { timeout: 120_000 });
    await expect(dialog).toHaveCount(0);
    await expect(transcript).toContainText("Assistant team");
    await expect(window.getByText("Team · Spreadsheets (1/2)").first()).toBeVisible();
    await expect(window.getByText("Team · Documents (2/2)").first()).toBeVisible();

    const kickoff = server.requests.find((request) =>
      lastUser(request).includes("Handle this request with a team of assistants"),
    );
    expect(systemPrompt(kickoff!)).toContain("# Équipe d'assistants demandée");
    expect(kickoff!.toolNames).toContain("team_up");

    // Each child works under its assistant's sheet and tools; the second gets the first's report.
    const spreadsheets = server.requests.find((request) => activeName(request) === "Tableurs");
    expect(lastUser(spreadsheets!)).toContain("sous-tâche 1/2");
    expect(lastUser(spreadsheets!)).not.toContain("@tableurs");
    expect(spreadsheets!.toolNames).toContain("bash");
    expect(spreadsheets!.toolNames).not.toContain("team_up");
    expect(spreadsheets!.toolNames).not.toContain("drawio_open");
    const documents = server.requests.find((request) => activeName(request) === "Documents");
    expect(lastUser(documents!)).toContain("- Spreadsheets : Rapport Tableurs : total 12 400 €.");
    expect(documents!.toolNames).toContain("write");
    expect(documents!.toolNames).not.toContain("bash");

    // The final review has no tool; its remark goes back once to the Documents subtask.
    const reviews = server.requests.filter((request) =>
      systemPrompt(request).includes("relecteur de l'équipe"),
    );
    expect(reviews).toHaveLength(1);
    expect(reviews[0]!.toolNames).toEqual([]);
    expect(
      server.requests.some(
        (request) =>
          activeName(request) === "Documents" &&
          lastUser(request).includes("Remarque du relecteur de l'équipe : Citer le total"),
      ),
    ).toBe(true);

    // Jarvis receives every report and the review, and answers in the asking thread.
    const assembled = server.requests.find((request) =>
      (lastTool(request) ?? "").includes("The team has finished"),
    );
    const result = lastTool(assembled!)!;
    expect(result).toContain("## 1. Spreadsheets — Calculer le total des ventes de mars.");
    expect(result).toContain("Rapport Documents corrigé : note.docx cite 12 400 €.");
    expect(result).toContain("Subtask 2: Citer le total dans la note.");
  } finally {
    await harness.close();
    await server.close();
  }
});
