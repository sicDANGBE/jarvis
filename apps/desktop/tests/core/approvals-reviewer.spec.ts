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
import {
  startScriptedOpenAiServer,
  type ScriptedChatRequest,
} from "../helpers/scripted-openai-server";

async function send(window: Page, text: string) {
  await window.getByTestId("composer").fill(text);
  await window.getByTestId("composer").press("Enter");
}

/** The reviewer's verdict is chosen by the command the agent proposes. */
function reviewerVerdict(request: ScriptedChatRequest): string {
  const prompt = request.messages.at(-1)?.content ?? "";
  if (prompt.includes("echo sûr"))
    return '{"verdict":"allow","reason":"Demandé par l\'utilisateur."}';
  if (prompt.includes("rm -rf")) return '{"verdict":"deny","reason":"Suppression non demandée."}';
  return '{"verdict":"unsure","reason":"Cible ambiguë."}';
}

// Issue #54: in automatic approval, a reviewer model allows, blocks (the user may allow anyway,
// the agent gets a neutral message) or defers to the user when unsure.
test("automatic approval: the reviewer allows, blocks or asks the user", async () => {
  test.setTimeout(150_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const reviews: ScriptedChatRequest[] = [];
  const server = await startScriptedOpenAiServer((request) => {
    const system = request.messages[0]?.content ?? "";
    if (system.includes("relecteur de sécurité")) {
      reviews.push(request);
      return { text: reviewerVerdict(request) };
    }
    if (!request.toolNames.includes("bash")) return { text: "Reviewer thread" };
    const last = request.messages.at(-1);
    if (last?.role === "tool") return { text: `Outil : ${last.content}` };
    const ask = (last?.content ?? "").toLowerCase();
    const command = ask.includes("sûr")
      ? "echo sûr-1"
      : ask.includes("efface")
        ? "rm -rf build-ancien"
        : "echo autre-3";
    return { tool: "bash", args: { command } };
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
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("reviewer")],
    scrubProviderEnv: true,
    testMode: "background",
    envOverrides: { JARVIS_APPROVAL_DEFAULT_MODE: "auto" },
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Reviewer thread");
    await expect(window.getByTestId("approval-mode")).toHaveText("Automatic approval");
    const card = window.getByTestId("extension-dialog");
    const transcript = window.getByTestId("transcript");

    // Allowed by the reviewer: no card. It saw the user's words, never the agent's replies.
    await send(window, "Fais quelque chose de sûr");
    await expect(transcript).toContainText("Outil : sûr-1");
    await expect(card).toHaveCount(0);
    expect(reviews.at(-1)?.messages.at(-1)?.content).toContain("Fais quelque chose de sûr");

    // Blocked: the user sees why and may allow anyway; refused, the agent gets a neutral message.
    await send(window, "Efface le dossier");
    await expect(card).toContainText("The reviewer blocked this action: Suppression non demandée.");
    await card.getByRole("button", { name: "Refuse", exact: true }).click();
    await expect(transcript).toContainText("Blocked by the reviewer. Do not try again");
    await expect(transcript).not.toContainText("Outil : Suppression non demandée");

    // Unsure: the usual card, with the reviewer's reason.
    await send(window, "Une autre chose");
    await expect(card).toContainText("The reviewer is unsure: Cible ambiguë.");
    await card.getByRole("button", { name: "Allow once" }).click();
    await expect(transcript).toContainText("Outil : autre-3");
  } finally {
    await harness.close();
    await server.close();
  }
});
