import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { expect, test } from "@playwright/test";

import { isValidSettingValue } from "../../electron/jarvis/managed-settings";
import { SpeechService, speechUrl, synthesizeSpeech } from "../../electron/jarvis/speech";
import { speechChunks, speechText } from "../../src/features/speech/speech-text";

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

async function serve(handler: (request: IncomingMessage, response: ServerResponse) => void) {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` };
}

const CONFIG = { model: "kokoro", voice: "ff_siwis", speed: 1 };

test.describe("synthèse vocale (#47)", () => {
  test("adresse et réglages", () => {
    expect(speechUrl("http://gpu:8000/v1/")).toBe("http://gpu:8000/v1/audio/speech");
    expect(speechUrl("http://gpu:8000/v1/audio/speech")).toBe("http://gpu:8000/v1/audio/speech");
    expect(isValidSettingValue("voice.speech.url", "")).toBe(true);
    expect(isValidSettingValue("voice.speech.url", "http://gpu:8000/v1")).toBe(true);
    expect(isValidSettingValue("voice.speech.url", "ftp://gpu")).toBe(false);
    expect(isValidSettingValue("voice.speech.url", "http://a:b@gpu/v1")).toBe(false);
    expect(isValidSettingValue("voice.speech.model", "speaches-ai/piper-fr_FR-siwis-medium")).toBe(
      true,
    );
    expect(isValidSettingValue("voice.speech.voice", "deux mots")).toBe(false);
    expect(isValidSettingValue("voice.speech.speed", "1.2")).toBe(true);
    expect(isValidSettingValue("voice.speech.speed", "3")).toBe(false);
    expect(isValidSettingValue("voice.speech.secret", "Majuscules")).toBe(false);
  });

  test("le texte lu : sans Markdown, code ni adresses", () => {
    const text = speechText(
      [
        "# Bilan",
        "",
        "- **Premier** point, voir [la note](https://intra/note).",
        "- Deuxième `point`.",
        "",
        "```bash",
        "rm -rf /tmp/x",
        "```",
        "",
        "| Nom | Valeur |",
        "| --- | --- |",
        "| a | 1 |",
        "",
        "Lien brut : https://example.com/page fin.",
      ].join("\n"),
    );
    expect(text).toContain("Bilan.");
    expect(text).toContain("Premier point, voir la note.");
    expect(text).toContain("Deuxième point.");
    expect(text).not.toMatch(/rm -rf|https?:|\*\*|`|---|#/);
    expect(text).toContain("Lien brut : fin.");
  });

  test("les morceaux : phrases entières, le premier court", () => {
    const sentence = "Voici une phrase de longueur moyenne pour le test. ";
    const chunks = speechChunks(sentence.repeat(40).trim(), 120, 400);
    expect(chunks[0]!.length).toBeLessThanOrEqual(120);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(400);
      expect(chunk.endsWith(".")).toBe(true);
    }
    expect(chunks.join(" ")).toBe(sentence.repeat(40).trim());
    // Une phrase sans ponctuation plus longue que la limite se coupe sur une espace.
    const long = speechChunks("mot ".repeat(300), 100, 300);
    expect(long.every((chunk) => chunk.length <= 300 && !chunk.startsWith(" "))).toBe(true);
    expect(long.join(" ").split(" ").length).toBe(300);
    expect(speechChunks("…  ---  ")).toEqual([]);
  });

  test("POST /v1/audio/speech : modèle, voix, vitesse, clé ; le son revient tel quel", async () => {
    const seen: { url?: string; auth?: string; body?: Record<string, unknown> } = {};
    const { server, url } = await serve((request, response) => {
      readBody(request)
        .then((body) => {
          seen.url = request.url;
          seen.auth = request.headers.authorization;
          seen.body = JSON.parse(body) as Record<string, unknown>;
          response.setHeader("content-type", "audio/wav; charset=binary");
          response.end(Buffer.from("RIFF-son"));
        })
        .catch(() => undefined);
    });
    try {
      const result = await synthesizeSpeech(
        { url, ...CONFIG, speed: 1.2, apiKey: "s3cret" },
        "  Bonjour.  ",
      );
      expect(Buffer.from(result.audio).toString()).toBe("RIFF-son");
      expect(result.mimeType).toBe("audio/wav");
      expect(seen.url).toBe("/v1/audio/speech");
      expect(seen.auth).toBe("Bearer s3cret");
      expect(seen.body).toEqual({
        model: "kokoro",
        input: "Bonjour.",
        voice: "ff_siwis",
        speed: 1.2,
        response_format: "wav",
      });
    } finally {
      server.close();
    }
  });

  test("une erreur du service est rapportée avec son message", async () => {
    const { server, url } = await serve((_request, response) => {
      response.statusCode = 404;
      response.end("voice not found");
    });
    try {
      await expect(synthesizeSpeech({ url, ...CONFIG }, "Bonjour.")).rejects.toThrow(
        "HTTP 404 : voice not found",
      );
    } finally {
      server.close();
    }
  });

  test("le service : texte validé, une demande par fenêtre, annulée à l'arrêt", async () => {
    let closed = 0;
    const { server, url } = await serve((request) => {
      request.on("close", () => (closed += 1));
      // Ne répond jamais : seule l'annulation termine la demande.
    });
    try {
      const service = new SpeechService({
        available: () => true,
        config: () => Promise.resolve({ url, ...CONFIG }),
        failed: (detail) => `Lecture interrompue : ${detail}`,
      });
      await expect(service.synthesize(1, 42)).rejects.toThrow("texte invalide");
      await expect(service.synthesize(1, "x".repeat(2000))).rejects.toThrow("texte invalide");

      const first = service.synthesize(1, "Première.");
      const other = service.synthesize(2, "Autre fenêtre.");
      await new Promise((resolve) => setTimeout(resolve, 100));
      // La demande suivante de la même fenêtre remplace la première.
      const second = service.synthesize(1, "Seconde.");
      await expect(first).rejects.toThrow("Lecture interrompue : interrompue");
      await new Promise((resolve) => setTimeout(resolve, 100));
      service.cancel(1);
      await expect(second).rejects.toThrow("interrompue");
      service.cancel(2);
      await expect(other).rejects.toThrow("interrompue");
      await expect.poll(() => closed).toBe(3);
    } finally {
      server.close();
    }
  });

  test("non réglé : refusé sans appel", async () => {
    let calls = 0;
    const service = new SpeechService({
      available: () => false,
      config: () => {
        calls += 1;
        return Promise.resolve({ url: "http://127.0.0.1:9/v1", ...CONFIG });
      },
      failed: (detail) => detail,
    });
    await expect(service.synthesize(1, "Bonjour.")).rejects.toThrow("non réglée");
    expect(calls).toBe(0);
  });
});
