import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import {
  startScriptedOpenAiServer,
  type ScriptedChatRequest,
  type ScriptedReply,
} from "../helpers/scripted-openai-server";

const MAIN_ANSWER = "Le registre des traitements recense chaque usage des données personnelles.";

/** The main thread answers once; the side conversation (no tools) answers its question. */
function scriptModel(request: ScriptedChatRequest): ScriptedReply {
  const system = request.messages.find((message) => message.role === "system")?.content ?? "";
  if (system.includes("<extrait>")) return { text: "Un registre est une liste tenue à jour." };
  if (!request.toolNames.includes("bash")) return { text: "Side thread" };
  return { text: MAIN_ANSWER };
}

async function dragSelect(page: Page, phrase: string): Promise<void> {
  const box = await page.evaluate((target) => {
    const root = [...document.querySelectorAll(".timeline-item--assistant [data-annotation-root]")]
      .reverse()
      .find((element) => element.textContent?.includes(target));
    if (!root) throw new Error(`Missing reply text ${target}`);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const index = node.nodeValue?.indexOf(target) ?? -1;
      if (index < 0) continue;
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + target.length);
      const rect = range.getBoundingClientRect();
      return { left: rect.left, right: rect.right, y: rect.top + rect.height / 2 };
    }
    throw new Error(`Phrase not in one text node: ${target}`);
  }, phrase);
  await page.mouse.move(box.left + 1, box.y);
  await page.mouse.down();
  await page.mouse.move(box.right - 1, box.y, { steps: 8 });
  await page.mouse.up();
}

// Issue #21: a side conversation on a selected passage answers without tools, leaves the main
// conversation untouched, and brings its exchange back as an explicit message to send.
test("asks aside on a passage and brings the answer back", async () => {
  test.setTimeout(120_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer(scriptModel);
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
    initialWorkspaces: [await makeWorkspace("side")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Side thread");
    const transcript = window.getByTestId("transcript");
    await window.getByTestId("composer").fill("Qu'est-ce que le registre ?");
    await window.getByTestId("composer").press("Enter");
    await expect(transcript).toContainText(MAIN_ANSWER);
    const mainMessages = await transcript.locator(".timeline-item").count();

    await dragSelect(window, "registre des traitements");
    await window.getByTestId("ask-aside").click();
    const panel = window.getByTestId("side-conversation");
    await expect(panel).toContainText("registre des traitements");
    await panel.getByRole("textbox", { name: "Side question" }).fill("C'est quoi un registre ?");
    await panel.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(panel).toContainText("Un registre est une liste tenue à jour.");

    // The side session had no tools and saw the excerpt; the main thread did not move.
    const side = server.requests.find((request) =>
      request.messages.some((message) => message.content.includes("<extrait>")),
    );
    expect(side?.toolNames).toEqual([]);
    await expect(transcript.locator(".timeline-item")).toHaveCount(mainMessages);
    await expect(transcript).not.toContainText("Un registre est une liste");

    await panel.getByRole("button", { name: "Bring back" }).click();
    await expect(panel).toHaveCount(0);
    await expect(window.getByTestId("composer")).toHaveValue(
      /About “registre des traitements”, I asked aside:[\s\S]*Answer: Un registre est une liste tenue à jour\./,
    );
  } finally {
    await harness.close();
    await server.close();
  }
});
