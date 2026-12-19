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
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";

const TURNS = 8;
const longReply = (turn: number) =>
  Array.from(
    { length: 14 },
    (_, line) =>
      `Réponse ${turn}, paragraphe ${line + 1} : un texte assez long pour remplir l'écran.`,
  ).join("\n\n");

// Issue #24: one mark per user message on the right of a long thread, placed where the message
// sits; a hover shows the prompt and the turn's statistics, a click scrolls back to it.
test("navigation markers follow the messages and show turn statistics", async () => {
  test.setTimeout(180_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  let turn = 0;
  const server = await startScriptedOpenAiServer((request) =>
    request.toolNames.includes("bash")
      ? { text: longReply(++turn), usage: { prompt: 1_200, completion: 340 } }
      : { text: "Rail thread" },
  );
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
          models: [{ id: "scripted", contextWindow: 200_000, maxTokens: 1_000 }],
        },
      },
    }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("navigation-rail")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Rail thread");
    const composer = window.getByTestId("composer");
    for (let index = 1; index <= TURNS; index += 1) {
      await composer.fill(`Question numéro ${index}`);
      await composer.press("Enter");
      await expect(window.getByTestId("transcript")).toContainText(
        `Réponse ${index}, paragraphe 14`,
      );
    }

    const markers = window.getByTestId("navigation-marker");
    await expect(markers).toHaveCount(TURNS);
    // Marks go down the rail in message order, the first near the top.
    const tops = await markers.evaluateAll((nodes) =>
      nodes.map((node) => Number.parseFloat((node as HTMLElement).style.top)),
    );
    expect(tops[0]).toBeLessThan(5);
    for (let index = 1; index < tops.length; index += 1) {
      expect(tops[index]).toBeGreaterThan(tops[index - 1] ?? 0);
    }

    // The thread follows the latest reply, so the first question is out of view.
    const pane = window.getByTestId("timeline-pane");
    await expect(pane.getByText("Question numéro 1", { exact: true })).toHaveCount(0);

    await markers.first().hover();
    const card = window.getByTestId("navigation-card");
    await expect(card).toContainText("Message 1");
    await expect(card).toContainText("Question numéro 1");
    await expect(card).toContainText("scripted");
    await expect(card).toContainText("Tool calls");

    await markers.first().click();
    await expect(pane.getByText("Question numéro 1", { exact: true })).toBeInViewport();
    // The message being read is marked, and the step buttons move one message at a time.
    await expect(markers.first()).toHaveAttribute("aria-current", "location");
    await expect(window.getByTestId("navigation-window")).toBeVisible();
    await window.getByTestId("navigation-next").click();
    await expect(pane.getByText("Question numéro 2", { exact: true })).toBeInViewport();
    await expect(markers.nth(1)).toHaveAttribute("aria-current", "location");
    await window.getByTestId("navigation-previous").click();
    await expect(markers.first()).toHaveAttribute("aria-current", "location");
    // The arrow keys go from mark to mark.
    await markers.first().focus();
    await window.keyboard.press("ArrowDown");
    await expect(markers.nth(1)).toBeFocused();
  } finally {
    await harness.close();
    await server.close();
  }
});
