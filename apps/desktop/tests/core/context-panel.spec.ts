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

const isSummaryRequest = (messages: readonly { readonly content: string }[]) =>
  messages.some((message) => /summar/i.test(message.content));

// Issue #82: the context panel splits the gauge's count by source (the parts add up to it),
// explains context versus cumulative cache, shows the raw request, and compacts in the
// background: a message sent meanwhile leaves once the compaction ends.
test("the context panel explains the gauge and compacts in the background", async () => {
  test.setTimeout(150_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  let answers = 0;
  const server = await startScriptedOpenAiServer((request) => {
    if (request.toolNames.length === 0 && isSummaryRequest(request.messages)) {
      // The compaction's summary takes a while: the user writes meanwhile.
      return { text: "## Goal\nBudget review.", delayMs: 4_000 };
    }
    if (!request.toolNames.includes("bash")) return { text: "Context thread" };
    answers += 1;
    return {
      text: `Answer ${answers} ${"détail ".repeat(200)}`,
      usage: { prompt: 6_000 + answers * 1_000, completion: 400 },
    };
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
      compaction: { enabled: true, reserveTokens: 2_000, keepRecentTokens: 50 },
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
          models: [{ id: "scripted", contextWindow: 20_000, maxTokens: 1_000 }],
        },
      },
    }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("context-panel")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Context thread");
    const composer = window.getByTestId("composer");
    for (const text of ["Prépare le budget", "Ajoute les frais de déplacement"]) {
      await composer.fill(`${text} ${"contexte ".repeat(150)}`);
      await composer.press("Enter");
      await expect(window.getByTestId("transcript")).toContainText(`Answer ${answers || 1}`);
    }
    await expect(window.getByTestId("transcript")).toContainText("Answer 2");

    // The ring opens the panel.
    await window.locator(".context-meter__ring").click();
    const panel = window.getByTestId("context-panel");
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId("context-total")).toContainText("of 20k tokens");

    // The parts add up to exactly the gauge's count.
    const gauge = await window.evaluate(async () => {
      const state = await globalThis.window.piApp!.getState();
      return Object.values(state.sessionUsageBySession)[0]?.context?.tokens ?? null;
    });
    expect(gauge).toBe(8_400);
    const parts = await panel
      .locator("[data-testid^='context-part-']")
      .evaluateAll((items) => items.map((item) => Number(item.getAttribute("data-tokens"))));
    expect(parts).toHaveLength(8);
    expect(parts.reduce((sum, tokens) => sum + tokens, 0)).toBe(gauge);
    expect(
      Number(await panel.getByTestId("context-part-messages").getAttribute("data-tokens")),
    ).toBeGreaterThan(0);
    expect(
      Number(await panel.getByTestId("context-part-tools").getAttribute("data-tokens")),
    ).toBeGreaterThan(0);

    // Context versus cumulative cache, in plain words.
    await expect(panel.getByTestId("context-explanation")).toContainText(
      "the cumulative cache read soon exceeds the context size",
    );

    // The raw request: the system prompt, the declared tools and the messages.
    await panel.getByRole("button", { name: "Show the raw context" }).click();
    const raw = panel.getByTestId("context-raw");
    await expect(raw).toContainText('"systemPrompt"');
    await expect(raw).toContainText('"name": "bash"');
    await expect(raw).toContainText("Prépare le budget");

    // Compaction in the background: the user closes the panel and writes on.
    await panel.getByRole("button", { name: "Compact in the background" }).click();
    await expect(panel.getByRole("status")).toContainText("Compacting");
    await panel.getByRole("button", { name: "Close" }).click();
    await composer.fill("Et le total ?");
    await composer.press("Enter");
    await expect(window.getByTestId("transcript")).toContainText("Answer 3", { timeout: 60_000 });
    await expect(window.getByRole("alert")).toHaveCount(0);

    // The message left after the summary was written, not before.
    const summaryAt = server.requests.findIndex((request) => isSummaryRequest(request.messages));
    const sentAt = server.requests.findIndex((request) =>
      request.messages.some((message) => message.content.includes("Et le total ?")),
    );
    expect(summaryAt).toBeGreaterThanOrEqual(0);
    expect(sentAt).toBeGreaterThan(summaryAt);
  } finally {
    await harness.close();
    await server.close();
  }
});
