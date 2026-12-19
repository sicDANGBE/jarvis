import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";

interface ScriptedRequest {
  readonly toolNames: readonly string[];
  readonly messages: readonly { readonly content: string }[];
}

/** Pi's compaction summary: no tools, a summarization prompt, and the conversation itself. */
const isSummaryRequest = (request: ScriptedRequest) =>
  request.toolNames.length === 0 &&
  request.messages.some((message) => /summar/i.test(message.content)) &&
  request.messages.some((message) => message.content.includes("Prépare le budget"));

// A conversation compacts by itself, in the background, once its context passes the threshold
// (400k by default, Settings › Application), long before a large window fills up.
test("a conversation compacts by itself past the threshold the user chose", async () => {
  test.setTimeout(150_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  let answers = 0;
  const server = await startScriptedOpenAiServer((request) => {
    if (isSummaryRequest(request)) {
      return { text: "## Goal\nBudget review.", delayMs: 1_500 };
    }
    if (!request.toolNames.includes("bash")) return { text: "Threshold thread" };
    answers += 1;
    return {
      text: `Answer ${answers} ${"détail ".repeat(100)}`,
      usage: { prompt: answers === 1 ? 10_000 : 30_000, completion: 400 },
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
      compaction: { enabled: true, keepRecentTokens: 50 },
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
          // Pi alone would compact near 984k tokens.
          models: [{ id: "scripted", contextWindow: 1_000_000, maxTokens: 1_000 }],
        },
      },
    }),
  );
  await writeFile(
    join(userDataDir, "jarvis-settings.json"),
    JSON.stringify({ "context.compactionThreshold": "20000" }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("compaction-threshold")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Threshold thread");
    const composer = window.getByTestId("composer");
    const transcript = window.getByTestId("transcript");

    await composer.fill("Prépare le budget");
    await composer.press("Enter");
    await expect(transcript).toContainText("Answer 1");
    expect(server.requests.some((request) => isSummaryRequest(request))).toBe(false);

    // The gauge shows the threshold, not the window's end.
    await window.locator(".context-meter__ring").click();
    const panel = window.getByTestId("context-panel");
    await expect(panel).toContainText("Compacts automatically at 20k tokens");
    await panel.getByRole("button", { name: "Close" }).click();

    // Past 20k tokens, the summary is written without the user asking.
    await composer.fill("Ajoute les frais de déplacement");
    await composer.press("Enter");
    await expect(transcript).toContainText("Answer 2");
    await expect
      .poll(() => server.requests.some((request) => isSummaryRequest(request)), {
        timeout: 30_000,
      })
      .toBe(true);

    // The user writes on meanwhile; the message leaves once the summary is in.
    await composer.fill("Et le total ?");
    await composer.press("Enter");
    await expect(transcript).toContainText("Answer 3", { timeout: 60_000 });
    await expect(window.getByRole("alert")).toHaveCount(0);

    // Settings › Application shows the threshold and offers the presets.
    await window.keyboard.press(desktopShortcut(","));
    const surface = window.getByTestId("settings-surface");
    await surface.getByRole("button", { name: "Application", exact: true }).click();
    const select = surface.getByRole("combobox", { name: "Summarize the conversation past" });
    await expect(select).toHaveValue("20000");
    await expect(select.locator("option")).toHaveText([
      "100k tokens",
      "200k tokens",
      "400k tokens",
      "800k tokens",
      "The model's own limit",
      "20k tokens",
    ]);
    await select.selectOption("400000");
    await expect
      .poll(() =>
        window.evaluate(async () =>
          (await globalThis.window.piApp!.getManagedSettings()).find(
            (setting) => setting.key === "context.compactionThreshold",
          ),
        ),
      )
      .toMatchObject({ value: "400000", source: "user" });
  } finally {
    await harness.close();
    await server.close();
  }
});
