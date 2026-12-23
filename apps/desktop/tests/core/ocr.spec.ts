import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { appendFile, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  createNamedThread,
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
  stubNextOpenDialog,
  writeTinyPng,
} from "../helpers/electron-app";
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";

/** A fake OCR service: a vision model behind /v1/chat/completions. */
async function startOcrServer() {
  const requests: { url: string; body: Record<string, unknown> }[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      requests.push({
        url: request.url ?? "",
        body: JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>,
      });
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          choices: [{ message: { content: `FACTURE n° ${requests.length} — total 42 €` } }],
        }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function configure(window: Page, url: string): Promise<void> {
  await window.keyboard.press(desktopShortcut(","));
  const surface = window.getByTestId("settings-surface");
  await surface.getByRole("button", { name: "Text recognition", exact: true }).click();
  await surface.getByLabel("OCR service address", { exact: true }).fill(url);
  await surface.getByLabel("OCR service address", { exact: true }).press("Enter");
  await surface.getByLabel("OCR model", { exact: true }).fill("allenai/olmOCR-2-7B-1025-FP8");
  await surface.getByLabel("OCR model", { exact: true }).press("Enter");
  await expect(surface.getByLabel("Images as text for models without vision")).toBeChecked();
  await expect(surface.getByTestId("ocr-remote")).toHaveCount(0);
  await window.keyboard.press("Escape");
}

// Issue #45: a model without vision receives the text of an attached image, and the agent reads
// a scanned file of the discussion's folder with ocr_read, through the configured OCR service.
test("a model without vision reads images through the OCR service", async () => {
  test.setTimeout(180_000);
  const ocr = await startOcrServer();
  const llm = await startScriptedOpenAiServer((request) => {
    if (!request.toolNames.includes("ocr_read")) return { text: "OCR thread" };
    const last = request.messages.at(-1);
    if (last?.role === "user") return { tool: "ocr_read", args: { path: "scan.png" } };
    return { text: "Les deux documents sont lus." };
  });
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspace = await makeWorkspace("ocr-workspace");
  await writeTinyPng(join(workspace, "scan.png"));
  const imageDir = await mkdtemp(join(tmpdir(), "jarvis-ocr-image-"));
  const imagePath = join(imageDir, "facture.png");
  await writeTinyPng(imagePath);
  // A different image from the scan (bytes after IEND), so each one is recognized.
  await appendFile(imagePath, "facture");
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
          baseUrl: llm.baseUrl,
          api: "openai-completions",
          apiKey: "unused",
          models: [{ id: "scripted", input: ["text"] }],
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
    await configure(window, ocr.url);
    await createNamedThread(window, "OCR thread");
    await stubNextOpenDialog(harness, [imagePath]);
    await window.getByRole("button", { name: "Attach files" }).click();
    await expect(window.getByRole("button", { name: "View facture.png" })).toBeVisible();
    await window.getByTestId("composer").fill("Que disent ces documents ?");
    await window.getByTestId("composer").press("Enter");
    await expect(
      window.getByTestId("transcript").getByText("Les deux documents sont lus."),
    ).toBeVisible({ timeout: 90_000 });

    // The OCR service received the image as a data URL, with the model set in Settings.
    expect(ocr.requests.length).toBeGreaterThanOrEqual(2);
    expect(ocr.requests[0]!.url).toBe("/v1/chat/completions");
    expect(JSON.stringify(ocr.requests[0]!.body)).toContain("data:image/png;base64,");
    expect(ocr.requests[0]!.body.model).toBe("allenai/olmOCR-2-7B-1025-FP8");

    // The model got the attached image's text in the prompt, and the scan's text from the tool.
    const prompt = llm.requests.find((request) =>
      request.messages.some((message) => message.content.includes("Que disent")),
    );
    const user = prompt!.messages.find((message) => message.content.includes("Que disent"));
    expect(user!.content).toContain("Text recognized in the image (OCR)");
    expect(user!.content).toMatch(/FACTURE n° \d — total 42 €/);
    const toolResult = llm.requests.at(-1)!.messages.find((message) => message.role === "tool");
    expect(toolResult!.content).toMatch(/FACTURE n° \d — total 42 €/);
    // The tool call shows in the conversation, with the file it read.
    await expect(window.getByTestId("transcript")).toContainText("scan.png");
  } finally {
    await harness.close();
    await llm.close();
    await ocr.close();
  }
});
