import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  createNamedThread,
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";

const axeSource = readFile(createRequire(__filename).resolve("axe-core/axe.min.js"), "utf8");

interface AxeViolation {
  readonly id: string;
  readonly impact: string | null;
  readonly nodes: readonly string[];
}

/** WCAG 2.2 A and AA rules from axe-core, run in the window as it is now. */
async function audit(window: Page): Promise<readonly AxeViolation[]> {
  await window.evaluate(await axeSource);
  return window.evaluate(async () => {
    const axe = (
      globalThis as unknown as {
        axe: {
          run: (
            context: Document,
            options: unknown,
          ) => Promise<{
            violations: {
              id: string;
              impact: string | null;
              nodes: { target: string[]; failureSummary?: string }[];
            }[];
          }>;
        };
      }
    ).axe;
    const result = await axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      },
    });
    return result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      nodes: violation.nodes
        .slice(0, 5)
        .map((node) => `${node.target.join(" ")} :: ${node.failureSummary ?? ""}`),
    }));
  });
}

async function expectNoViolations(window: Page, screen: string) {
  const violations = await audit(window);
  expect(violations, `${screen}: ${JSON.stringify(violations, null, 2)}`).toEqual([]);
}

async function seedScriptedAgent(agentDir: string, baseUrl: string) {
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
          models: [{ id: "scripted" }],
        },
      },
    }),
  );
}

// Issue #85: the main screens pass an automatic audit (axe, WCAG 2.2 AA); a keyboard user sends
// a message, answers an approval request and hears the reply; a shortcut is changed, works,
// and is kept after a restart.
test("accessibility: audit, keyboard approval, announced reply, custom shortcuts", async () => {
  test.setTimeout(180_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer((request) => {
    if (!request.toolNames.includes("bash")) return { text: "Accessible thread" };
    const last = request.messages.at(-1);
    if (last?.role === "tool") return { text: `Résultat : ${last.content}` };
    return { tool: "bash", args: { command: "echo accessible-85" } };
  });
  await seedScriptedAgent(agentDir, server.baseUrl);
  const workspace = await makeWorkspace("accessibility");
  const launch = () =>
    launchDesktop(userDataDir, {
      agentDir,
      initialWorkspaces: [workspace],
      scrubProviderEnv: true,
      testMode: "background",
      envOverrides: { JARVIS_APPROVAL_DEFAULT_MODE: "ask" },
    });
  let harness = await launch();
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Accessible thread");
    await expect(window.getByRole("region", { name: "Conversation" })).toBeVisible();
    await expectNoViolations(window, "conversation");

    // The keyboard alone: type, send, answer the approval request.
    const composer = window.getByTestId("composer");
    await composer.focus();
    await window.keyboard.type("Lance la commande");
    await window.keyboard.press("Enter");
    const card = window.getByRole("alertdialog", { name: /Allow bash/ });
    await expect(card).toBeVisible();
    await expect(card).toContainText("echo accessible-85");
    await expectNoViolations(window, "approval request");
    await expect(card.getByRole("button", { name: "Allow once" })).toBeFocused();
    await window.keyboard.press("Enter");
    await expect(window.getByRole("article", { name: "Jarvis's reply" }).last()).toContainText(
      "Résultat : accessible-85",
    );
    // Screen readers hear the reply once, when the run ends.
    await expect(window.getByTestId("conversation-announcer")).toHaveText(
      "Jarvis replied: Résultat : accessible-85",
    );

    // Settings › Keyboard shortcuts: Ctrl+Shift+K now opens the command palette.
    await window.keyboard.press(desktopShortcut(","));
    const settings = window.getByTestId("settings-surface");
    await expect(settings).toBeVisible();
    await expectNoViolations(window, "settings");
    await settings.getByRole("button", { name: "SSH", exact: true }).click();
    await expect(settings.getByRole("heading", { name: "Hosts" })).toBeVisible();
    await expectNoViolations(window, "settings ssh");
    await settings.getByRole("button", { name: "Keyboard shortcuts" }).click();
    await expectNoViolations(window, "settings shortcuts");
    await window.getByRole("button", { name: "Change the “Command palette” shortcut" }).click();
    const record = window.getByTestId("shortcut-record-open-command-palette");
    await expect(record).toBeFocused();
    // A chord another command uses is refused, with the reason.
    await window.keyboard.press(desktopShortcut("B"));
    await expect(window.getByTestId("shortcuts-message")).toHaveText(
      "These keys already open “Toggle sidebar”.",
    );
    await window.keyboard.press(desktopShortcut("Shift+K"));
    await expect(window.getByTestId("shortcuts-message")).toHaveText(
      "“Command palette” shortcut changed.",
    );
    await expect(window.getByTestId("shortcut-open-command-palette")).toContainText("Shift");

    await window.keyboard.press(desktopShortcut("K"));
    await expect(window.getByTestId("command-palette")).toHaveCount(0);
    await window.keyboard.press(desktopShortcut("Shift+K"));
    await expect(window.getByTestId("command-palette")).toBeVisible();
    await expectNoViolations(window, "command palette");
    await window.keyboard.press("Escape");
  } finally {
    await harness.close();
  }

  // Kept after a restart.
  harness = await launch();
  try {
    const window = await harness.firstWindow();
    const settings = window.getByTestId("settings-surface");
    await expect(settings).toBeVisible();
    await settings.getByRole("button", { name: "Keyboard shortcuts" }).click();
    await expect(window.getByTestId("shortcut-open-command-palette")).toContainText("Shift");
    await window.getByTestId("shortcut-restore-open-command-palette").click();
    await expect(window.getByTestId("shortcuts-message")).toHaveText(
      "Original “Command palette” shortcut restored.",
    );
    await window.keyboard.press(desktopShortcut("K"));
    await expect(window.getByTestId("command-palette")).toBeVisible();
  } finally {
    await harness.close();
    await server.close();
  }
});
