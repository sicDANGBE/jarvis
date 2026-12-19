import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
  type PiAppWindow,
} from "../helpers/electron-app";
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";

const editor = join(__dirname, "../../vendor/onlyoffice/x2t/x2t.wasm");

function zipEntry(file: string, entry: string): string {
  return execFileSync("unzip", ["-p", file, entry], { encoding: "utf8" });
}

async function runOfficeScript(
  name: string,
  steps: readonly { tool: string; args: Record<string, unknown> }[],
  check: (context: {
    readonly window: Awaited<ReturnType<Awaited<ReturnType<typeof launchDesktop>>["firstWindow"]>>;
    readonly harness: Awaited<ReturnType<typeof launchDesktop>>;
    readonly workspace: string;
    readonly outputs: readonly string[];
  }) => Promise<void>,
): Promise<void> {
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspace = await makeWorkspace(name);
  const outputs: string[] = [];
  let step = 0;
  const server = await startScriptedOpenAiServer((request) => {
    if (!request.toolNames.includes("office_open")) return { text: "Office thread" };
    const last = request.messages.at(-1);
    if (last?.role === "tool") outputs.push(last.content);
    const next = steps[step++];
    if (next) return next;
    return { text: "Documents prêts." };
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
    initialWorkspaces: [workspace],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Office thread");
    await window.getByTestId("composer").fill("Prépare les documents");
    await window.getByTestId("composer").press("Enter");
    // The documents open in the side panel's Document tab.
    await expect(window.getByTestId("office-panel")).toBeVisible({ timeout: 90_000 });
    await expect(window.getByTestId("transcript").getByText("Documents prêts.")).toBeVisible({
      timeout: 150_000,
    });
    await check({ window, harness, workspace, outputs });
    // Nothing went out: no network access at all was seen by the gateway.
    const activity = await window.evaluate(() =>
      (window as PiAppWindow).piApp!.getNetworkActivity(),
    );
    expect(activity).toEqual([]);
  } finally {
    await harness.close();
    await server.close();
  }
}

// Issue #81: the agent fills a Word template and exports it as PDF, then changes a cell and a
// formula of a spreadsheet, in the ONLYOFFICE editors the user sees; the user's own edits are
// saved too; nothing goes out.
test("the agent writes Word and Excel documents in the offline office suite", async () => {
  test.skip(!existsSync(editor), "ONLYOFFICE not fetched (node scripts/fetch-onlyoffice.mjs)");
  test.setTimeout(240_000);
  const steps = [
    { tool: "office_open", args: { path: "lettre.docx" } },
    {
      tool: "office_run",
      args: {
        code: "const doc = Api.GetDocument(); const p = doc.GetElement(0); p.AddText('Bonjour {{nom}}, voici le compte rendu.'); return doc.GetElementsCount();",
      },
    },
    {
      tool: "office_run",
      args: {
        code: "Api.GetDocument().SearchAndReplace({ searchString: '{{nom}}', replaceString: 'Madame Dupont' });",
      },
    },
    { tool: "office_read", args: {} },
    { tool: "office_export", args: { format: "pdf" } },
    { tool: "office_open", args: { path: "budget.xlsx" } },
    {
      tool: "office_run",
      args: {
        code: "const s = Api.GetActiveSheet(); s.GetRange('A1').SetValue('Loyer'); s.GetRange('B1').SetValue(1200); s.GetRange('A2').SetValue('Courses'); s.GetRange('B2').SetValue(300); s.GetRange('B3').SetValue('=SUM(B1:B2)'); return s.GetRange('B3').GetValue();",
      },
    },
    { tool: "office_read", args: {} },
  ];
  await runOfficeScript("office-editor", steps, async ({ window, harness, workspace, outputs }) => {
    await expect(window.getByTestId("office-file")).toHaveText("budget.xlsx");
    await expect(window.getByTestId("office-status")).toHaveText("Saved");
    const host = harness.electronApp
      .windows()
      .find((page) => page.url().startsWith("jarvis-office:"));
    expect(host).toBeDefined();

    // The Word template is filled, saved as .docx, and exported as PDF next to it.
    expect(outputs[3]).toContain("Bonjour Madame Dupont, voici le compte rendu.");
    const documentXml = zipEntry(join(workspace, "lettre.docx"), "word/document.xml");
    expect(documentXml).toContain("Madame Dupont");
    expect(documentXml).not.toContain("{{nom}}");
    expect(outputs[4]).toContain("lettre.pdf");
    const pdf = await readFile(join(workspace, "lettre.pdf"));
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");

    // The spreadsheet's formula is computed in the editor and kept in the .xlsx file.
    expect(outputs[6]).toContain("1500");
    expect(outputs[7]).toContain('"formula":"=SUM(B1:B2)"');
    const sheetXml = zipEntry(join(workspace, "budget.xlsx"), "xl/worksheets/sheet1.xml");
    expect(sheetXml).toMatch(/<f>SUM\(B1:B2\)<\/f><v>1500<\/v>/);

    // The user's own edits are saved to the same file: type in a cell of the spreadsheet.
    const frame = host!.frameLocator('iframe[name="frameEditor"]');
    await frame.locator("#ce-cell-name").fill("D1");
    await frame.locator("#ce-cell-name").press("Enter");
    // The grid takes the focus back before the user types.
    await expect(frame.locator("#ce-cell-name")).not.toBeFocused();
    await host!.keyboard.type("Vérifié");
    await host!.keyboard.press("Enter");
    await expect
      .poll(() => zipEntry(join(workspace, "budget.xlsx"), "xl/sharedStrings.xml"), {
        timeout: 30_000,
      })
      .toContain("Vérifié");
    await expect(window.getByTestId("office-status")).toHaveText("Saved");
  });
});

// Issue #81: a presentation gets a new slide, and an OpenDocument text stays an OpenDocument file.
test("the agent edits a presentation and an OpenDocument text", async () => {
  test.skip(!existsSync(editor), "ONLYOFFICE not fetched (node scripts/fetch-onlyoffice.mjs)");
  test.setTimeout(240_000);
  const steps = [
    { tool: "office_open", args: { path: "revue.pptx" } },
    {
      tool: "office_run",
      args: {
        code: "const pres = Api.GetPresentation(); const slide = Api.CreateSlide(); pres.AddSlide(slide); const shape = Api.CreateShape('rect', 6000000, 1000000, Api.CreateNoFill(), Api.CreateStroke(0, Api.CreateNoFill())); shape.GetDocContent().GetElement(0).AddText('Bilan trimestriel'); slide.AddObject(shape); return pres.GetSlidesCount();",
      },
    },
    { tool: "office_read", args: {} },
    { tool: "office_open", args: { path: "notes.odt" } },
    {
      tool: "office_run",
      args: { code: "Api.GetDocument().GetElement(0).AddText('Note de service');" },
    },
    { tool: "office_export", args: { format: "docx" } },
  ];
  await runOfficeScript("office-formats", steps, async ({ window, workspace, outputs }) => {
    await expect(window.getByTestId("office-file")).toHaveText("notes.odt");
    expect(outputs[2]).toContain("Bilan trimestriel");
    const slides = execFileSync("unzip", ["-Z1", join(workspace, "revue.pptx")], {
      encoding: "utf8",
    });
    expect(slides).toMatch(/ppt\/slides\/slide\d+\.xml/);
    expect(zipEntry(join(workspace, "notes.odt"), "mimetype")).toBe(
      "application/vnd.oasis.opendocument.text",
    );
    expect(zipEntry(join(workspace, "notes.odt"), "content.xml")).toContain("Note de service");
    expect(zipEntry(join(workspace, "notes.docx"), "word/document.xml")).toContain(
      "Note de service",
    );
  });
});
