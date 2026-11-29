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
  type ScriptedReply,
} from "../helpers/scripted-openai-server";

/** The model: cut-off reply, then a full context, then a normal answer after the user acts. */
function scriptModel(request: ScriptedChatRequest): ScriptedReply {
  if (!request.toolNames.includes("bash")) return { text: "Endings thread" };
  const ask = [...request.messages].reverse().find((message) => message.role === "user");
  const text = ask?.content ?? "";
  if (text.includes("long answer"))
    return { text: "First half of the answer", finishReason: "length" };
  if (text.includes("Continue exactly")) return { text: "Second half." };
  if (text.includes("too much")) return { text: "", finishReason: "length" };
  if (text.includes("Say nothing")) return { text: "" };
  if (text.includes("did not answer")) return { text: "Here is my answer." };
  return { text: "ok" };
}

// Issue #52: a reply that stops at the length limit, or a full context window, is no longer a
// silent end: the timeline says what happened and offers the next step.
test("explains a cut-off reply and a full context, with the next step", async () => {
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
    initialWorkspaces: [await makeWorkspace("run-endings")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Endings thread");
    const transcript = window.getByTestId("transcript");
    const composer = window.getByTestId("composer");

    await composer.fill("Give me a long answer");
    await composer.press("Enter");
    const ending = transcript.getByTestId("run-ending");
    await expect(ending).toContainText("The reply was cut off: length limit reached");
    await ending.getByRole("button", { name: "Continue" }).click();
    await expect(transcript).toContainText("Second half.");

    await composer.fill("This is too much");
    await composer.press("Enter");
    await expect(transcript.getByTestId("run-ending").last()).toContainText(
      "The conversation is too long for the model",
    );
    await expect(
      transcript.getByRole("button", { name: "Compact the conversation" }),
    ).toBeVisible();

    // A turn that ends with nothing says so and can be tried again.
    await composer.fill("Say nothing");
    await composer.press("Enter");
    const empty = transcript.getByTestId("run-ending").last();
    await expect(empty).toContainText("Jarvis did not answer");
    await empty.getByRole("button", { name: "Try again" }).click();
    await expect(transcript).toContainText("Here is my answer.");
  } finally {
    await harness.close();
    await server.close();
  }
});
