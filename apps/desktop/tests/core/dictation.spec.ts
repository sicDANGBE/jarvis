import { createServer, type IncomingMessage } from "node:http";
import { writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { WebSocketServer } from "ws";
import {
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  openNewThread,
} from "../helpers/electron-app";
import { desktopShortcut } from "../helpers/native-input";

/** A WAV the fake microphone loops: a second of "voice" (a tone), then a second of silence. */
async function writeVoiceWav(path: string): Promise<void> {
  const rate = 16_000;
  const samples = rate * 2;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0, "ascii");
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8, "ascii");
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36, "ascii");
  wav.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < rate; index += 1) {
    wav.writeInt16LE(
      Math.round(Math.sin((index / rate) * 2 * Math.PI * 220) * 9000),
      44 + index * 2,
    );
  }
  await writeFile(path, wav);
}

async function launch(prefix: string) {
  const userDataDir = await makeUserDataDir();
  const microphone = join(userDataDir, "voice.wav");
  await writeVoiceWav(microphone);
  return launchDesktop(userDataDir, {
    initialWorkspaces: [await makeWorkspace(prefix)],
    testMode: "background",
    envOverrides: { JARVIS_TEST_FAKE_MICROPHONE: microphone },
  });
}

/** Settings › Voice: the service, then back to the conversation. */
async function configure(
  window: Page,
  fields: { url: string; model: string; protocol?: string },
): Promise<void> {
  await expect(window.getByTestId("dictation")).toHaveCount(0);
  await window.keyboard.press(desktopShortcut(","));
  const surface = window.getByTestId("settings-surface");
  await surface.getByRole("button", { name: "Voice", exact: true }).click();
  if (fields.protocol) {
    await surface.getByRole("combobox", { name: "Protocol" }).selectOption(fields.protocol);
  }
  const address = surface.getByRole("textbox", { name: "Service address" });
  await address.fill(fields.url);
  await address.press("Enter");
  const model = surface.getByRole("textbox", { name: "Model" });
  await model.fill(fields.model);
  await model.press("Enter");
  // A local service: nothing warns that the voice leaves this computer.
  await expect(surface.getByTestId("voice-remote")).toHaveCount(0);
  await window.getByRole("button", { name: "Back to app" }).click();
  await openNewThread(window);
}

async function dictate(window: Page, seconds: number): Promise<void> {
  const microphone = window.getByTestId("dictation");
  await expect(microphone).toBeVisible();
  await window.getByTestId("new-thread-composer").fill("Note :");
  await microphone.click();
  await expect(microphone).toHaveAttribute("data-phase", "recording");
  await window.waitForTimeout(seconds * 1000);
  await microphone.click();
  await expect(microphone).toHaveAttribute("data-phase", "idle", { timeout: 15_000 });
}

// Issue #46: the microphone fills the composer, without sending, through either protocol.
test("dictation through /v1/audio/transcriptions fills the composer", async () => {
  test.setTimeout(120_000);
  const requests: { url: string; body: string }[] = [];
  const server = createServer((request: IncomingMessage, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      requests.push({ url: request.url ?? "", body: Buffer.concat(chunks).toString("latin1") });
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ text: "Bonjour Jarvis." }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const harness = await launch("dictation-transcriptions");
  try {
    const window = await harness.firstWindow();
    await configure(window, {
      url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
      model: "openai/whisper-large-v3-turbo",
    });
    await dictate(window, 1.5);
    await expect(window.getByTestId("new-thread-composer")).toHaveValue(/^Note : Bonjour Jarvis\./);
    expect(requests.length).toBeGreaterThan(0);
    expect(requests[0]!.url).toBe("/v1/audio/transcriptions");
    expect(requests[0]!.body).toContain("openai/whisper-large-v3-turbo");
    expect(requests[0]!.body).toContain('name="language"\r\n\r\nfr');
    expect(requests[0]!.body).toContain("WAVEfmt");
  } finally {
    await harness.close();
    server.close();
  }
});

test("dictation through /v1/realtime streams the text into the composer", async () => {
  test.setTimeout(120_000);
  const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await new Promise<void>((resolve) => wss.once("listening", () => resolve()));
  const received: Record<string, unknown>[] = [];
  wss.on("connection", (socket) => {
    socket.send(JSON.stringify({ type: "session.created", id: "s" }));
    let spoke = false;
    socket.on("message", (raw) => {
      const message = JSON.parse(String(raw)) as Record<string, unknown>;
      received.push(message);
      if (message.type === "input_audio_buffer.append" && !spoke) {
        spoke = true;
        socket.send(JSON.stringify({ type: "transcription.delta", delta: "Bonjour" }));
      }
      if (message.type === "input_audio_buffer.commit" && message.final === true) {
        socket.send(JSON.stringify({ type: "transcription.delta", delta: " Voxtral." }));
        socket.send(JSON.stringify({ type: "transcription.done", text: "Bonjour Voxtral." }));
      }
    });
  });
  const harness = await launch("dictation-realtime");
  try {
    const window = await harness.firstWindow();
    await configure(window, {
      url: `http://127.0.0.1:${(wss.address() as AddressInfo).port}/v1`,
      model: "mistralai/Voxtral-Mini-4B-Realtime-2602",
      protocol: "realtime",
    });
    const microphone = window.getByTestId("dictation");
    await window.getByTestId("new-thread-composer").fill("Note :");
    await microphone.click();
    // The text appears while the user is still speaking.
    await expect(window.getByTestId("new-thread-composer")).toHaveValue("Note : Bonjour", {
      timeout: 10_000,
    });
    await microphone.click();
    await expect(window.getByTestId("new-thread-composer")).toHaveValue("Note : Bonjour Voxtral.", {
      timeout: 15_000,
    });
    expect(received[0]).toEqual({
      type: "session.update",
      model: "mistralai/Voxtral-Mini-4B-Realtime-2602",
      language: "fr",
    });
    expect(received.some((message) => message.type === "input_audio_buffer.append")).toBe(true);
    expect(received.at(-1)).toEqual({ type: "input_audio_buffer.commit", final: true });
  } finally {
    await harness.close();
    wss.close();
  }
});
