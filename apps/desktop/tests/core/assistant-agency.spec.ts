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
import {
  startScriptedOpenAiServer,
  type ScriptedChatRequest,
} from "../helpers/scripted-openai-server";

const systemPrompt = (request: ScriptedChatRequest) =>
  request.messages.find((message) => message.role === "system")?.content ?? "";
const lastUser = (request: ScriptedChatRequest) =>
  [...request.messages].reverse().find((message) => message.role === "user")?.content ?? "";
const sent = (requests: readonly ScriptedChatRequest[], words: string) =>
  [...requests].reverse().find((request) => lastUser(request).includes(words));

// Issue #44: the agency's configuration provides a locked assistant; choosing it changes the
// tools Pi really receives, and the choice carries over to the folder's next conversations.
test("agency assistants: real tools, generalist by default, remembered per folder", async () => {
  test.setTimeout(180_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer((request) =>
    request.toolNames.includes("read")
      ? { text: `Réponse ${request.toolNames.length}` }
      : { text: "Titre" },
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
  await writeFile(
    join(userDataDir, "jarvis-config.json"),
    JSON.stringify({
      assistants: [
        {
          id: "expert-excel",
          version: 2,
          name: { fr: "Expert Excel", en: "Excel expert" },
          business: {
            reason: { fr: "Les classeurs de l'agence.", en: "The agency's workbooks." },
            mission: "Construire et vérifier les classeurs.",
            whenToCall: ["Un tableau"],
            instructions: "Suis le gabarit de l'agence.",
          },
          technical: { tools: ["read", "bash"] },
        },
      ],
    }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("assistant-agency")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    const composer = window.getByTestId("composer");
    const transcript = window.getByTestId("transcript");
    const selector = window.getByTestId("assistant-selector");

    // 1. Generalist by default: Jarvis alone, with all its tools.
    await createNamedThread(window, "Premier fil");
    await expect(selector).toContainText("Jarvis");
    await composer.fill("Bonjour Jarvis");
    await composer.press("Enter");
    await expect(transcript).toContainText("Réponse", { timeout: 60_000 });
    const generalist = sent(server.requests, "Bonjour Jarvis")!;
    expect(generalist.toolNames).toEqual(expect.arrayContaining(["read", "bash", "write"]));

    // 2. The agency's assistant: Pi receives only its tools.
    await selector.click();
    await window.getByRole("menuitemradio", { name: /Excel expert/ }).click();
    await expect(window.getByText("Assistant: Excel expert").first()).toBeVisible();
    await composer.fill("Vérifie le classeur");
    await composer.press("Enter");
    await expect(transcript).toContainText("Réponse 2", { timeout: 60_000 });
    const narrowed = sent(server.requests, "Vérifie le classeur")!;
    expect([...narrowed.toolNames].sort()).toEqual(["bash", "read"]);
    expect(systemPrompt(narrowed)).toContain("Assistant actif : Expert Excel");

    // 3. A new conversation in the same folder starts with that assistant.
    await createNamedThread(window, "Deuxième fil");
    await composer.fill("Et ce tableau");
    await composer.press("Enter");
    await expect(transcript).toContainText("Réponse 2", { timeout: 60_000 });
    await expect(selector).toContainText("Excel expert");
    await expect(window.getByText("Assistant: Excel expert").first()).toBeVisible();
    expect([...sent(server.requests, "Et ce tableau")!.toolNames].sort()).toEqual(["bash", "read"]);

    // 4. Back to Jarvis: the folder forgets the assistant.
    await selector.click();
    await window.getByRole("menuitemradio", { name: /Jarvis/ }).click();
    await expect(selector).toContainText("Jarvis");
    await createNamedThread(window, "Troisième fil");
    await expect(selector).toContainText("Jarvis");
    await composer.fill("Encore Jarvis");
    await composer.press("Enter");
    await expect(transcript).toContainText("Réponse", { timeout: 60_000 });
    expect(sent(server.requests, "Encore Jarvis")!.toolNames).toContain("write");

    // 5. The assistants page says where it comes from.
    await window.getByTestId("sidebar-assistants").click();
    await expect(window.getByTestId("assistant-row-expert-excel")).toBeVisible();
    await expect(
      window.getByText(/Provided by the agency: you can narrow it, not widen it\./),
    ).toBeVisible();
  } finally {
    await harness.close();
    await server.close();
  }
});
