import { readdir, readFile, writeFile } from "node:fs/promises";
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

// Issue #31: turned on by the agency's configuration, the audit log records the agent's tool
// calls, is visible to the user, shows in Settings › Activity, exports, and detects tampering.
test("audit log: records tool calls, shows them, exports and detects tampering", async () => {
  test.setTimeout(150_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer((request) => {
    if (!request.toolNames.includes("bash")) return { text: "Audit thread" };
    const last = request.messages.at(-1);
    return last?.role === "tool"
      ? { text: "Commande lancée." }
      : { tool: "bash", args: { command: "echo audit-token-42" } };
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
  await writeFile(
    join(userDataDir, "jarvis-config.json"),
    JSON.stringify({ audit: { enabled: true, retentionDays: 30 } }),
  );
  const workspace = await makeWorkspace("audit");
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
    // The user is told the log is on.
    await expect(window.getByTestId("audit-indicator")).toHaveText(/Activity log on/);

    await createNamedThread(window, "Audit thread");
    await window.getByTestId("composer").fill("Lance la commande");
    await window.getByTestId("composer").press("Enter");
    await expect(window.getByTestId("transcript")).toContainText("Commande lancée.");

    await window.getByTestId("audit-indicator").click();
    const surface = window.getByTestId("settings-surface");
    await expect(surface.getByTestId("audit-integrity")).toHaveText("Intact");
    const row = surface.getByTestId("activity-row").filter({ hasText: "bash · echo" });
    await expect(row).toBeVisible();
    await expect(row).toContainText("Done");
    await row.getByRole("button").click();
    await expect(row).toContainText("Started");
    await expect(row).toContainText("Finished");
    // The thread shows among the actions taken without asking.
    await expect(surface).toContainText("1 tool calls");

    // Export (the save dialog answers for the test).
    const exportPath = join(userDataDir, "export.csv");
    await harness.electronApp.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (() =>
        Promise.resolve({ canceled: false, filePath })) as typeof dialog.showSaveDialog;
    }, exportPath);
    await surface.getByRole("button", { name: "Export CSV" }).click();
    await expect.poll(() => readFile(exportPath, "utf8").catch(() => "")).toContain("tool-call");
    const exported = await readFile(exportPath, "utf8");
    expect(exported).toMatch(/^# anchor [0-9a-f]{64}/);
    // Without content (the default): the command's arguments are not kept.
    expect(exported).not.toContain("audit-token-42");
  } finally {
    await harness.close();
  }

  // Tamper with one entry: the next launch detects it and shows it.
  const auditDir = join(userDataDir, "audit");
  const [file] = (await readdir(auditDir)).filter((name) => name.endsWith(".jsonl"));
  const lines = (await readFile(join(auditDir, file!), "utf8")).split("\n");
  const index = lines.findIndex((line) => line.includes('"target":"echo"'));
  lines[index] = lines[index]!.replace('"target":"echo"', '"target":"true"');
  await writeFile(join(auditDir, file!), lines.join("\n"));

  harness = await launch();
  try {
    const window = await harness.firstWindow();
    await window.keyboard.press(desktopShortcut(","));
    const surface = window.getByTestId("settings-surface");
    await surface.getByRole("button", { name: "Activity", exact: true }).click();
    await expect(surface.getByTestId("audit-integrity")).toHaveText("Altered");
    await expect(surface).toContainText(file!);
  } finally {
    await harness.close();
    await server.close();
  }
});
