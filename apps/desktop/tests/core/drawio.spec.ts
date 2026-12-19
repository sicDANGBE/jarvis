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

const editor = join(__dirname, "../../vendor/drawio/index.html");

const DIAGRAM = `<mxfile><diagram name="Réseau"><mxGraphModel><root>
<mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="2" value="Serveur intranet" style="rounded=1;whiteSpace=wrap;" vertex="1" parent="1">
<mxGeometry x="40" y="40" width="160" height="60" as="geometry"/></mxCell>
<mxCell id="3" value="Poste agent" style="rounded=1;whiteSpace=wrap;" vertex="1" parent="1">
<mxGeometry x="280" y="40" width="160" height="60" as="geometry"/></mxCell>
<mxCell id="4" edge="1" parent="1" source="3" target="2"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel></diagram></mxfile>`;

// Issue #29: the agent writes a diagram, opens it in the draw.io editor the user sees, and exports
// it; the editor works without any network access.
test("the agent draws a diagram in the offline draw.io editor", async () => {
  test.skip(!existsSync(editor), "draw.io not fetched (node scripts/fetch-drawio.mjs)");
  test.setTimeout(150_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspace = await makeWorkspace("drawio");
  const steps = [
    { tool: "write", args: { path: "schema.drawio", content: DIAGRAM } },
    { tool: "drawio_open", args: { path: "schema.drawio" } },
    { tool: "drawio_export", args: { format: "svg" } },
  ];
  const outputs: string[] = [];
  let step = 0;
  const server = await startScriptedOpenAiServer((request) => {
    if (!request.toolNames.includes("drawio_open")) return { text: "Diagram thread" };
    const last = request.messages.at(-1);
    if (last?.role === "tool") outputs.push(last.content);
    const next = steps[step++];
    if (next) return next;
    return { text: "Schéma prêt." };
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
    await createNamedThread(window, "Diagram thread");
    await window.getByTestId("composer").fill("Dessine le réseau");
    await window.getByTestId("composer").press("Enter");

    // The diagram opens in the side panel's draw.io tab.
    const panel = window.getByTestId("drawio-panel");
    await expect(panel).toBeVisible({ timeout: 60_000 });
    await expect(window.getByTestId("transcript").getByText("Schéma prêt.")).toBeVisible({
      timeout: 60_000,
    });
    await expect(panel).toContainText("schema.drawio");

    // The editor shows the agent's shapes.
    const host = harness.electronApp
      .windows()
      .find((page) => page.url().startsWith("jarvis-drawio:"));
    expect(host).toBeDefined();
    const frame = host!.frameLocator("#editor");
    await expect(frame.getByText("Serveur intranet").first()).toBeVisible({ timeout: 30_000 });

    // The editor is a native view above the page: it starts after the panel's resize handle, so
    // the whole edge can be dragged, and it steps aside while the panel is being resized.
    const nativeViews = () =>
      harness.electronApp.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().flatMap((owner) =>
          owner.contentView.children.map((child) => child.getBounds()),
        ),
      );
    const handle = window.locator(".workbench__resize-handle");
    const handleBox = (await handle.boundingBox())!;
    await expect
      .poll(async () => (await nativeViews())[0]?.x ?? 0)
      .toBeGreaterThanOrEqual(Math.floor(handleBox.x + handleBox.width));
    const panelWidth = async () =>
      (await window.locator("#task-workbench").boundingBox())?.width ?? 0;
    const before = await panelWidth();
    const middle = handleBox.y + handleBox.height / 2;
    await window.mouse.move(handleBox.x + 2, middle);
    await window.mouse.down();
    await window.mouse.move(handleBox.x - 60, middle, { steps: 4 });
    await expect.poll(nativeViews).toEqual([]);
    await window.mouse.move(handleBox.x - 120, middle, { steps: 4 });
    await window.mouse.up();
    await expect.poll(panelWidth).toBeGreaterThan(before + 100);
    await expect.poll(async () => (await nativeViews()).length).toBe(1);

    // The export sits next to the diagram.
    expect(outputs[2]).toContain("schema.svg");
    const svg = await readFile(join(workspace, "schema.svg"), "utf8");
    expect(svg).toContain("<svg");
    expect(svg).toContain("Serveur intranet");

    // The user's edits are saved to the same file: delete the shapes in the editor.
    await frame.locator(".geDiagramContainer").first().focus();
    await host!.keyboard.press("Control+A");
    await host!.keyboard.press("Delete");
    await expect
      .poll(() => readFile(join(workspace, "schema.drawio"), "utf8"), { timeout: 20_000 })
      .not.toContain("Poste agent");
    await expect(window.getByTestId("drawio-status")).toHaveText("Saved");

    // Nothing went out: no network access at all was seen by the gateway.
    const activity = await window.evaluate(() =>
      (window as PiAppWindow).piApp!.getNetworkActivity(),
    );
    expect(activity).toEqual([]);
  } finally {
    await harness.close();
    await server.close();
  }
});
