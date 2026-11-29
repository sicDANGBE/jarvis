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

// Issue #49: the user block opens a menu (mouse and keyboard) with usage, help, what's new,
// tutorial and about; « What's new » shows by itself once after an update.
test("account menu: keyboard, usage, what's new once, about and tutorial", async () => {
  test.setTimeout(150_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer((request) =>
    request.toolNames.includes("bash")
      ? { text: "Réponse comptée", usage: { prompt: 1_500, completion: 250 } }
      : { text: "Menu thread" },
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
          models: [{ id: "scripted", contextWindow: 100_000, maxTokens: 1_000 }],
        },
      },
    }),
  );
  // An older version ran here before: this launch follows an update.
  await writeFile(join(userDataDir, "last-version.json"), JSON.stringify({ version: "0.0.1" }));
  const workspace = await makeWorkspace("account-menu");
  const launch = () =>
    launchDesktop(userDataDir, {
      agentDir,
      initialWorkspaces: [workspace],
      scrubProviderEnv: true,
      testMode: "background",
    });

  let harness = await launch();
  try {
    const window = await harness.firstWindow();
    const whatsNew = window.getByTestId("account-dialog-whatsNew");
    await expect(whatsNew).toContainText("Version");
    await whatsNew.getByRole("button", { name: "Close" }).click();
    await expect(whatsNew).toHaveCount(0);

    await createNamedThread(window, "Menu thread");
    await window.getByTestId("composer").fill("Bonjour");
    await window.getByTestId("composer").press("Enter");
    await expect(window.getByTestId("transcript")).toContainText("Réponse comptée");

    // Keyboard: the identity button opens the menu, arrows move, Escape closes.
    const identity = window.getByRole("button", { name: /^Account:/ });
    await identity.focus();
    await window.keyboard.press("Enter");
    const menu = window.getByRole("menu", { name: "Account menu" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Settings" })).toBeFocused();
    await window.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitem", { name: "Keyboard shortcuts" })).toBeFocused();
    await window.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(identity).toBeFocused();

    // Usage counts the reply saved on this computer.
    await identity.click();
    await menu.getByRole("menuitem", { name: "Usage" }).click();
    const usage = window.getByTestId("usage-table");
    await expect(usage.getByRole("row", { name: /Today/ })).toContainText("2k / 250");
    await window.keyboard.press("Escape");

    await identity.click();
    await menu.getByRole("menuitem", { name: "Learn more" }).click();
    await expect(window.getByTestId("about-facts")).toContainText("Pi");
    await window.keyboard.press("Escape");

    await identity.click();
    await menu.getByRole("menuitem", { name: "Tutorial" }).click();
    const tutorial = window.getByTestId("account-dialog-tutorial");
    await expect(tutorial).toContainText("Step 1 of 4");
    for (let step = 0; step < 3; step += 1) {
      await tutorial.getByRole("button", { name: "Next" }).click();
    }
    await tutorial.getByRole("button", { name: "Finish" }).click();
    await expect(tutorial).toHaveCount(0);

    // Shortcuts open in Settings.
    await identity.click();
    await menu.getByRole("menuitem", { name: "Keyboard shortcuts" }).click();
    await expect(window.getByTestId("settings-surface")).toBeVisible();
  } finally {
    await harness.close();
  }

  // Same version again: no « What's new ».
  harness = await launch();
  try {
    const window = await harness.firstWindow();
    // It reopens on Settings, where the notice host is mounted too.
    await expect(window.getByTestId("settings-surface")).toBeVisible();
    await window.waitForTimeout(1_000);
    await expect(window.getByTestId("account-dialog-whatsNew")).toHaveCount(0);
  } finally {
    await harness.close();
    await server.close();
  }
});
