import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
  seedNamedTextSessionFixture,
  selectSession,
} from "../helpers/electron-app";

/** A spoken chunk: `seconds` of a quiet tone, as the service would render it. */
function wav(seconds: number): Buffer {
  const rate = 16_000;
  const samples = Math.round(rate * seconds);
  const data = Buffer.alloc(44 + samples * 2);
  data.write("RIFF", 0, "ascii");
  data.writeUInt32LE(36 + samples * 2, 4);
  data.write("WAVEfmt ", 8, "ascii");
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36, "ascii");
  data.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index += 1) {
    data.writeInt16LE(
      Math.round(Math.sin((index / rate) * 2 * Math.PI * 440) * 2000),
      44 + index * 2,
    );
  }
  return data;
}

interface SpeechRequest {
  readonly url: string;
  readonly auth: string | undefined;
  readonly body: { model?: string; input?: string; voice?: string; speed?: number };
}

async function speechServer(seconds: number) {
  const requests: SpeechRequest[] = [];
  let aborted = 0;
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      requests.push({
        url: request.url ?? "",
        auth: request.headers.authorization,
        body: JSON.parse(Buffer.concat(chunks).toString("utf8")) as SpeechRequest["body"],
      });
      response.setHeader("content-type", "audio/wav");
      response.end(wav(seconds));
    });
    request.on("close", () => {
      if (!response.writableEnded) aborted += 1;
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    server,
    requests,
    aborted: () => aborted,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
  };
}

async function configure(window: Page, url: string): Promise<void> {
  await window.keyboard.press(desktopShortcut(","));
  const surface = window.getByTestId("settings-surface");
  await surface.getByRole("button", { name: "Voice", exact: true }).click();
  for (const [name, value] of [
    ["Reading service address", url],
    ["Reading model", "speaches-ai/piper-fr_FR-siwis-medium"],
    ["Voice", "siwis"],
  ] as const) {
    const field = surface.getByRole("textbox", { name, exact: true });
    await field.fill(value);
    await field.press("Enter");
  }
  await surface.getByRole("combobox", { name: "Speed" }).selectOption("1.2");
  await expect(surface.getByTestId("speech-remote")).toHaveCount(0);
  await window.getByRole("button", { name: "Back to app" }).click();
}

const ANSWER = [
  "## Résumé",
  "",
  "Bonjour, je suis **Jarvis**. Voici [la documentation](https://example.com/doc).",
  "",
  "```js",
  "console.log('pas lu');",
  "```",
  "",
  "Deuxième phrase, puis la fin.",
].join("\n");

async function launch(prefix: string) {
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspacePath = await makeWorkspace(prefix);
  await seedAgentDir(agentDir);
  await seedNamedTextSessionFixture(agentDir, workspacePath, {
    title: "Réponse à lire",
    userText: "Fais le point",
    assistantText: ANSWER,
  });
  return launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });
}

// Issue #47: an answer is read aloud on request, through the service set in Settings › Voice.
test("an answer is read aloud, without its code nor its links", async () => {
  test.setTimeout(90_000);
  const speech = await speechServer(0.4);
  const harness = await launch("read-aloud");
  try {
    const window = await harness.firstWindow();
    await selectSession(window, "Réponse à lire");
    const answer = window.locator(".timeline-item--assistant", { hasText: "Deuxième phrase" });
    await expect(answer).toBeVisible();
    // No service yet: no button.
    await expect(answer.getByTestId("read-aloud")).toHaveCount(0);

    await configure(window, speech.url);
    await selectSession(window, "Réponse à lire");
    await answer.hover();
    const read = answer.getByTestId("read-aloud");
    await read.click();
    await expect(read).toHaveAttribute("aria-pressed", "true");
    // Read to the end, the button comes back.
    await expect(read).toHaveAttribute("aria-pressed", "false", { timeout: 20_000 });
    await expect(answer.getByTestId("read-aloud-error")).toHaveCount(0);

    expect(speech.requests.length).toBeGreaterThan(0);
    expect(speech.requests[0]!.url).toBe("/v1/audio/speech");
    expect(speech.requests[0]!.auth).toBeUndefined();
    expect(speech.requests[0]!.body).toMatchObject({
      model: "speaches-ai/piper-fr_FR-siwis-medium",
      voice: "siwis",
      speed: 1.2,
    });
    const spoken = speech.requests.map((request) => request.body.input).join(" ");
    expect(spoken).toContain("Résumé.");
    expect(spoken).toContain("Bonjour, je suis Jarvis. Voici la documentation.");
    expect(spoken).toContain("Deuxième phrase, puis la fin.");
    expect(spoken).not.toContain("console.log");
    expect(spoken).not.toContain("example.com");
    expect(spoken).not.toContain("**");
  } finally {
    await harness.close();
    speech.server.close();
  }
});

test("reading aloud stops at once", async () => {
  test.setTimeout(90_000);
  // Each chunk lasts long enough to be stopped while it plays.
  const speech = await speechServer(8);
  const harness = await launch("read-aloud-stop");
  try {
    const window = await harness.firstWindow();
    await configure(window, speech.url);
    await selectSession(window, "Réponse à lire");
    const answer = window.locator(".timeline-item--assistant", { hasText: "Deuxième phrase" });
    await answer.hover();
    const read = answer.getByTestId("read-aloud");
    await read.click();
    await expect(read).toHaveAttribute("data-phase", "playing", { timeout: 10_000 });
    await expect(read).toHaveAccessibleName("Stop reading");
    await read.click();
    await expect(read).toHaveAttribute("aria-pressed", "false");
    await expect(read).toHaveAccessibleName("Read the answer aloud");
    // Nothing more is asked once stopped.
    const asked = speech.requests.length;
    await window.waitForTimeout(1_500);
    expect(speech.requests.length).toBe(asked);
  } finally {
    await harness.close();
    speech.server.close();
  }
});
