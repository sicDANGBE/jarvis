import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
  expandToolGroups,
} from "../helpers/electron-app";
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";

function hasLibreOffice(): boolean {
  try {
    execFileSync("sh", ["-c", "command -v soffice"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const REPORT = "<h1>Compte rendu</h1><p>Réunion de l'agence du 30 novembre.</p>";

async function scriptedAgent(steps: { tool: string; args: Record<string, unknown> }[]) {
  const outputs: string[] = [];
  let step = 0;
  const server = await startScriptedOpenAiServer((request) => {
    if (!request.toolNames.includes("office_convert")) return { text: "Office thread" };
    const last = request.messages.at(-1);
    if (last?.role === "tool") outputs.push(last.content);
    const next = steps[step++];
    if (next) return next;
    return { text: `Terminé. ${outputs.at(-1) ?? ""}` };
  });
  return { server, outputs };
}

async function seedScripted(agentDir: string, baseUrl: string) {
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

// Issue #30: the agent writes a document and converts it to PDF and Word with LibreOffice.
test("the agent creates a document and converts it with the office suite", async () => {
  test.skip(!hasLibreOffice(), "LibreOffice not installed");
  test.setTimeout(180_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspace = await makeWorkspace("office");
  const { server, outputs } = await scriptedAgent([
    { tool: "write", args: { path: "compte-rendu.html", content: REPORT } },
    { tool: "office_convert", args: { path: "compte-rendu.html", format: "pdf" } },
    { tool: "office_convert", args: { path: "compte-rendu.html", format: "docx" } },
  ]);
  await seedScripted(agentDir, server.baseUrl);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspace],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Office thread");
    await window.getByTestId("composer").fill("Rédige le compte rendu en PDF et en Word");
    await window.getByTestId("composer").press("Enter");
    await expect(window.getByTestId("transcript").getByText(/^Terminé\./)).toBeVisible({
      timeout: 120_000,
    });
    expect(outputs[1]).toContain("compte-rendu.pdf");
    expect(outputs[2]).toContain("compte-rendu.docx");
    const pdf = await readFile(join(workspace, "compte-rendu.pdf"));
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const docx = await readFile(join(workspace, "compte-rendu.docx"));
    expect(docx.subarray(0, 2).toString()).toBe("PK");
    await expandToolGroups(window);
    await expect(
      window.getByTestId("transcript").getByText("Converted compte-rendu.html to pdf"),
    ).toBeVisible();
  } finally {
    await harness.close();
    await server.close();
  }
});

// Without a suite, the agent and the user are told what to do; the user can go back to the
// suite found on this computer from Settings.
test("without an office suite, the agent and Settings say what to do", async () => {
  test.setTimeout(120_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspace = await makeWorkspace("office-missing");
  await writeFile(join(workspace, "note.txt"), "Bonjour");
  // The user chose a program that is no longer there: it is not silently replaced.
  await writeFile(
    join(userDataDir, "jarvis-settings.json"),
    JSON.stringify({ "office.path": "/opt/disparu/soffice" }),
  );
  const { server, outputs } = await scriptedAgent([
    { tool: "office_convert", args: { path: "note.txt", format: "pdf" } },
  ]);
  await seedScripted(agentDir, server.baseUrl);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspace],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Office thread");
    await window.getByTestId("composer").fill("Convertis la note en PDF");
    await window.getByTestId("composer").press("Enter");
    await expect(window.getByTestId("transcript").getByText(/^Terminé\./)).toBeVisible({
      timeout: 60_000,
    });
    expect(outputs[0]).toContain("No office suite is available");
    expect(outputs[0]).toContain("Settings › Application");

    await window.keyboard.press(desktopShortcut(","));
    const surface = window.getByTestId("settings-surface");
    await surface.getByRole("button", { name: "Application", exact: true }).click();
    const officePath = surface.getByTestId("office-path");
    await expect(officePath).toContainText("/opt/disparu/soffice");
    const officeRow = surface.locator(".settings-row").filter({ hasText: "Office suite" }).last();
    await expect(officeRow.getByTestId("tool-state")).toHaveText("Not installed");
    // Back to the suite found on this computer.
    await officePath.getByRole("button", { name: "Automatic" }).click();
    await expect(officePath).toContainText("Automatic");
    if (hasLibreOffice()) {
      const row = surface.locator(".settings-row").filter({ hasText: "Office suite" }).last();
      await expect(row.getByTestId("tool-state")).toHaveText("Available");
    }
  } finally {
    await harness.close();
    await server.close();
  }
});
