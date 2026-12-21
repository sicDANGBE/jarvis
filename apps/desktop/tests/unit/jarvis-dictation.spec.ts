import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

import { expect, test } from "@playwright/test";
import { WebSocketServer } from "ws";

import {
  encodeWav,
  isDictationUrl,
  realtimeUrl,
  Segmenter,
  startRealtimeSession,
  startTranscriptionsSession,
  transcriptionsUrl,
  type DictationSink,
} from "../../electron/jarvis/dictation";
import { DictationService } from "../../electron/jarvis/dictation-service";
import { isValidSettingValue } from "../../electron/jarvis/managed-settings";
import { appendDictation, toPcm16 } from "../../src/features/dictation/dictation-text";

const RATE = 16_000;

/** PCM16: `seconds` of a tone (voice) or of silence. */
function pcm(seconds: number, voiced: boolean): Buffer {
  const samples = Math.round(seconds * RATE);
  const buffer = Buffer.alloc(samples * 2);
  for (let index = 0; index < samples; index += 1) {
    const value = voiced ? Math.round(Math.sin((index / RATE) * 2 * Math.PI * 220) * 8000) : 0;
    buffer.writeInt16LE(value, index * 2);
  }
  return buffer;
}

function recorder() {
  const texts: string[] = [];
  const errors: string[] = [];
  let resolveDone: () => void = () => undefined;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });
  const sink: DictationSink = {
    text: (text) => texts.push(text),
    done: () => resolveDone(),
    error: (message) => {
      errors.push(message);
      resolveDone();
    },
  };
  return { texts, errors, done, sink };
}

function readBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

test.describe("dictée (#46)", () => {
  test("adresses des deux protocoles et réglages validés", () => {
    expect(transcriptionsUrl("http://srv:8000/v1/")).toBe(
      "http://srv:8000/v1/audio/transcriptions",
    );
    expect(realtimeUrl("https://srv/v1")).toBe("wss://srv/v1/realtime");
    expect(realtimeUrl("http://srv:8000/v1/realtime")).toBe("ws://srv:8000/v1/realtime");
    expect(isDictationUrl("")).toBe(true);
    expect(isDictationUrl("ftp://srv")).toBe(false);
    expect(isDictationUrl("https://user:pw@srv/v1")).toBe(false);
    expect(isValidSettingValue("voice.transcription.protocol", "realtime")).toBe(true);
    expect(isValidSettingValue("voice.transcription.protocol", "grpc")).toBe(false);
    expect(isValidSettingValue("voice.transcription.language", "fr")).toBe(true);
    expect(isValidSettingValue("voice.transcription.language", "français")).toBe(false);
    expect(isValidSettingValue("voice.transcription.secret", "albert")).toBe(true);
    expect(isValidSettingValue("voice.transcription.secret", "sk-1234 x")).toBe(false);
  });

  test("le flux se coupe sur un silence, jamais au-delà de la limite ; le silence seul ne part pas", () => {
    const segmenter = new Segmenter({ minSeconds: 1, maxSeconds: 3, silenceMs: 300 });
    expect(segmenter.push(pcm(2, false))).toEqual([]);
    expect(segmenter.flush()).toBeUndefined();
    const ready = [
      ...segmenter.push(pcm(1.2, true)),
      ...segmenter.push(pcm(0.4, false)),
      ...segmenter.push(pcm(3.5, true)),
    ];
    expect(ready).toHaveLength(2);
    expect(ready[0]!.length).toBe(Math.round(1.5 * RATE) * 2); // coupée après 300 ms de silence
    expect(ready[1]!.length).toBe(3 * RATE * 2); // coupée à la limite
    expect(segmenter.flush()!.length).toBeGreaterThan(0);
    const wav = encodeWav(pcm(0.1, true));
    expect(wav.subarray(0, 4).toString()).toBe("RIFF");
    expect(wav.readUInt32LE(24)).toBe(RATE);
    expect(wav.length).toBe(44 + 0.1 * RATE * 2);
  });

  test("transcriptions : tranches envoyées dans l'ordre, avec modèle, langue et clé", async () => {
    const requests: { auth: string | undefined; body: string }[] = [];
    let call = 0;
    const server = createServer((request, response) => {
      readBody(request)
        .then((body) => {
          call += 1;
          requests.push({ auth: request.headers.authorization, body: body.toString("latin1") });
          response.setHeader("content-type", "application/json");
          // La première réponse arrive après la seconde : l'ordre reste celui de la parole.
          setTimeout(
            () => response.end(JSON.stringify({ text: ` tranche ${call}` })),
            call === 1 ? 150 : 0,
          );
        })
        .catch(() => undefined);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    try {
      const { texts, errors, done, sink } = recorder();
      const session = startTranscriptionsSession(
        { url, protocol: "transcriptions", model: "whisper", language: "fr", apiKey: "k" },
        sink,
        { segmenter: { minSeconds: 1, maxSeconds: 3, silenceMs: 300 } },
      );
      session.append(pcm(1.2, true));
      session.append(pcm(0.4, false));
      session.append(pcm(0.8, true));
      session.stop();
      await done;
      expect(errors).toEqual([]);
      expect(texts).toEqual(["tranche 1", "tranche 2"]);
      expect(requests[0]!.auth).toBe("Bearer k");
      expect(requests[0]!.body).toContain('name="model"\r\n\r\nwhisper');
      expect(requests[0]!.body).toContain('name="language"\r\n\r\nfr');
      expect(requests[0]!.body).toContain("RIFF");
    } finally {
      server.close();
    }
  });

  test("transcriptions : une erreur du service arrête la dictée avec son message", async () => {
    const server = createServer((request, response) => {
      readBody(request)
        .then(() => {
          response.statusCode = 404;
          response.end("The model `x` does not exist.");
        })
        .catch(() => undefined);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    try {
      const { texts, errors, done, sink } = recorder();
      const session = startTranscriptionsSession(
        { url, protocol: "transcriptions", model: "x", language: "" },
        sink,
      );
      session.append(pcm(0.5, true));
      session.stop();
      await done;
      expect(texts).toEqual([]);
      expect(errors[0]).toContain("HTTP 404");
      expect(errors[0]).toContain("does not exist");
    } finally {
      server.close();
    }
  });

  test("realtime : protocole de vLLM, texte au fil de l'eau, fin au commit final", async () => {
    const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await new Promise<void>((resolve) => wss.once("listening", () => resolve()));
    const received: Record<string, unknown>[] = [];
    let path = "";
    let auth: string | undefined;
    wss.on("connection", (socket, request) => {
      path = request.url ?? "";
      auth = request.headers.authorization;
      socket.send(JSON.stringify({ type: "session.created", id: "s1" }));
      socket.on("message", (raw) => {
        const message = JSON.parse(String(raw)) as Record<string, unknown>;
        received.push(message);
        if (message.type === "input_audio_buffer.append" && received.length === 3) {
          socket.send(JSON.stringify({ type: "transcription.delta", delta: "Bonjour" }));
        }
        if (message.type === "input_audio_buffer.commit" && message.final === true) {
          socket.send(JSON.stringify({ type: "transcription.delta", delta: " Jarvis" }));
          socket.send(JSON.stringify({ type: "transcription.done", text: "Bonjour Jarvis" }));
        }
      });
    });
    const url = `http://127.0.0.1:${(wss.address() as AddressInfo).port}/v1`;
    try {
      const { texts, errors, done, sink } = recorder();
      const session = startRealtimeSession(
        { url, protocol: "realtime", model: "voxtral", language: "fr", apiKey: "k" },
        sink,
      );
      session.append(pcm(0.5, true)); // 16 000 octets : trois envois de 4 096 et un reste
      await new Promise((resolve) => setTimeout(resolve, 200));
      session.stop();
      await done;
      expect(errors).toEqual([]);
      expect(texts.join("")).toBe("Bonjour Jarvis");
      expect(path).toBe("/v1/realtime");
      expect(auth).toBe("Bearer k");
      expect(received[0]).toEqual({ type: "session.update", model: "voxtral", language: "fr" });
      expect(received[1]).toEqual({ type: "input_audio_buffer.commit" });
      const appends = received.filter((message) => message.type === "input_audio_buffer.append");
      const bytes = appends.reduce(
        (total, message) => total + Buffer.from(String(message.audio), "base64").length,
        0,
      );
      expect(bytes).toBe(16_000);
      expect(received.at(-1)).toEqual({ type: "input_audio_buffer.commit", final: true });
    } finally {
      wss.close();
    }
  });

  test("realtime : une erreur du serveur arrête la dictée", async () => {
    const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await new Promise<void>((resolve) => wss.once("listening", () => resolve()));
    wss.on("connection", (socket) => {
      socket.send(JSON.stringify({ type: "session.created" }));
      socket.on("message", () =>
        socket.send(JSON.stringify({ type: "error", error: "model not found" })),
      );
    });
    const url = `http://127.0.0.1:${(wss.address() as AddressInfo).port}/v1`;
    try {
      const { errors, done, sink } = recorder();
      startRealtimeSession({ url, protocol: "realtime", model: "x", language: "" }, sink);
      await done;
      expect(errors).toEqual(["model not found"]);
    } finally {
      wss.close();
    }
  });

  test("une dictée appartient au renderer qui l'a ouverte", async () => {
    const appended: number[] = [];
    const events: unknown[] = [];
    let destroyed: () => void = () => undefined;
    const service = new DictationService({
      availability: () => ({ available: true, protocol: "transcriptions" }),
      config: () =>
        Promise.resolve({
          url: "http://x/v1",
          protocol: "transcriptions",
          model: "m",
          language: "fr",
        }),
      failed: (detail) => `Échec : ${detail}`,
      start: (_config, sink) => ({
        append: (chunk) => appended.push(chunk.byteLength),
        stop: () => sink.done(),
        cancel: () => appended.push(-1),
      }),
    });
    const id = await service.start({
      id: 7,
      send: (event) => events.push(event),
      once: (_name, listener) => {
        destroyed = listener;
      },
    });
    service.append(8, id, new Uint8Array(10)); // autre renderer : ignoré
    service.append(7, id, "pas du pcm");
    service.append(7, id, new Uint8Array(70_000)); // trop gros
    service.append(7, id, new Uint8Array(10));
    expect(appended).toEqual([10]);
    service.stop(7, id);
    expect(events).toEqual([{ id, kind: "done" }]);
    const second = await service.start({
      id: 7,
      send: () => undefined,
      once: (_n, l) => (destroyed = l),
    });
    destroyed();
    expect(appended).toEqual([10, -1]);
    service.append(7, second, new Uint8Array(10));
    expect(appended).toEqual([10, -1]);
  });

  test("le texte dicté s'ajoute au brouillon", () => {
    expect(appendDictation("", " Bonjour.", { first: true, protocol: "transcriptions" })).toBe(
      "Bonjour.",
    );
    expect(appendDictation("Note :", "Bonjour.", { first: true, protocol: "realtime" })).toBe(
      "Note : Bonjour.",
    );
    expect(
      appendDictation("Bonjour.", "Ça va ?", { first: false, protocol: "transcriptions" }),
    ).toBe("Bonjour. Ça va ?");
    expect(appendDictation("Bonj", "our", { first: false, protocol: "realtime" })).toBe("Bonjour");
    expect(Array.from(new Int16Array(toPcm16(new Float32Array([0, 1, -1])).buffer))).toEqual([
      0, 32767, -32768,
    ]);
  });
});
