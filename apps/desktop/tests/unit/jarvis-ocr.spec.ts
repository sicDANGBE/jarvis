import { mkdtemp, mkdir, stat, symlink, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { riskClass } from "../../electron/jarvis/approvals";
import { isValidSettingValue } from "../../electron/jarvis/managed-settings";
import { findProgram, pdfRasterizer } from "../../electron/jarvis/pdf-pages";
import {
  chatCompletionsUrl,
  mistralOcrUrl,
  OcrCache,
  recognizeText,
  replaceImages,
  type OcrConfig,
} from "../../electron/jarvis/ocr";
import {
  createOcrTool,
  ocrContextHandler,
  resolveOcrFile,
  type OcrDriver,
} from "../../electron/jarvis/ocr-extension";

function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () =>
      resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>),
    );
  });
}

async function serve(
  handler: (
    body: Record<string, unknown>,
    request: IncomingMessage,
    response: ServerResponse,
  ) => void,
) {
  const server = createServer((request, response) => {
    readJson(request)
      .then((body) => handler(body, request, response))
      .catch(() => undefined);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` };
}

/** The text of the first block of the first message. */
function firstText(messages: readonly unknown[] | undefined): string | undefined {
  return (messages?.[0] as { content: { text?: string }[] } | undefined)?.content[0]?.text;
}

const PNG = { data: Buffer.from("fausse image"), mimeType: "image/png" };

function driver(overrides: Partial<OcrDriver> = {}): OcrDriver {
  return {
    available: () => true,
    automatic: () => true,
    folders: () => [],
    recognize: (document) => Promise.resolve(`texte de ${document.data.toString()}`),
    ...overrides,
  };
}

test.describe("reconnaissance de texte (#45)", () => {
  test("adresses et réglages", () => {
    expect(chatCompletionsUrl("http://gpu:8000/v1/")).toBe("http://gpu:8000/v1/chat/completions");
    expect(chatCompletionsUrl("http://gpu:8000/v1/chat/completions")).toBe(
      "http://gpu:8000/v1/chat/completions",
    );
    expect(mistralOcrUrl("https://api.example/v1/ocr")).toBe("https://api.example/v1/ocr");
    expect(isValidSettingValue("ocr.url", "http://gpu:8000/v1")).toBe(true);
    expect(isValidSettingValue("ocr.url", "file:///etc")).toBe(false);
    expect(isValidSettingValue("ocr.protocol", "mistral")).toBe(true);
    expect(isValidSettingValue("ocr.protocol", "tesseract")).toBe(false);
    expect(isValidSettingValue("ocr.model", "allenai/olmOCR-2-7B-1025-FP8")).toBe(true);
    expect(isValidSettingValue("ocr.prompt", "Free OCR.")).toBe(true);
    expect(isValidSettingValue("ocr.prompt", "x".repeat(2001))).toBe(false);
    expect(isValidSettingValue("ocr.secret", "cle-ocr")).toBe(true);
    expect(riskClass("ocr_read")).toBe("read");
  });

  test("protocole chat : l'image en data URL, la consigne, le texte en retour", async () => {
    let seen: Record<string, unknown> | undefined;
    let auth: string | undefined;
    const { server, url } = await serve((body, request, response) => {
      seen = body;
      auth = request.headers.authorization;
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ choices: [{ message: { content: "  Facture n° 42  " } }] }));
    });
    try {
      const config: OcrConfig = { url, protocol: "chat", model: "olmocr", prompt: "", apiKey: "k" };
      await expect(recognizeText(config, PNG)).resolves.toBe("Facture n° 42");
      expect(auth).toBe("Bearer k");
      expect(seen).toMatchObject({ model: "olmocr", temperature: 0 });
      const content = (seen!.messages as { content: { type: string }[] }[])[0]!.content;
      expect(content[0]).toEqual({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${PNG.data.toString("base64")}` },
      });
      expect(content[1]).toMatchObject({ type: "text" });
      // Un PDF : page par page, s'il peut être rendu ; sinon une erreur claire.
      await expect(
        recognizeText(
          { ...config, prompt: "Free OCR." },
          { data: Buffer.from("%PDF"), mimeType: "application/pdf" },
        ),
      ).rejects.toThrow("Mistral OCR");
      const text = await recognizeText(
        config,
        { data: Buffer.from("%PDF"), mimeType: "application/pdf" },
        { rasterize: () => Promise.resolve([PNG, PNG]) },
      );
      expect(text).toBe("<!-- page 1 -->\nFacture n° 42\n\n<!-- page 2 -->\nFacture n° 42");
    } finally {
      server.close();
    }
  });

  test("protocole mistral : image ou PDF, pages en Markdown", async () => {
    const bodies: Record<string, unknown>[] = [];
    const { server, url } = await serve((body, _request, response) => {
      bodies.push(body);
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ pages: [{ markdown: "# Page 1" }, { markdown: "Page 2" }] }));
    });
    try {
      const config: OcrConfig = {
        url,
        protocol: "mistral",
        model: "mistral-ocr-latest",
        prompt: "",
      };
      await expect(
        recognizeText(config, { data: Buffer.from("%PDF"), mimeType: "application/pdf" }),
      ).resolves.toBe("# Page 1\n\nPage 2");
      await recognizeText(config, PNG);
      expect(bodies[0]).toEqual({
        model: "mistral-ocr-latest",
        document: {
          type: "document_url",
          document_url: `data:application/pdf;base64,${Buffer.from("%PDF").toString("base64")}`,
        },
      });
      expect((bodies[1]!.document as { type: string }).type).toBe("image_url");
    } finally {
      server.close();
    }
  });

  test("une erreur du service et un document trop gros", async () => {
    const { server, url } = await serve((_body, _request, response) => {
      response.statusCode = 400;
      response.end("model does not support images");
    });
    try {
      const config: OcrConfig = { url, protocol: "chat", model: "m", prompt: "" };
      await expect(recognizeText(config, PNG)).rejects.toThrow(
        "HTTP 400 : model does not support images",
      );
      await expect(
        recognizeText(config, { data: Buffer.alloc(21 * 1024 * 1024), mimeType: "image/png" }),
      ).rejects.toThrow("trop volumineux");
    } finally {
      server.close();
    }
  });

  test("les images du contexte remplacées par leur texte, le reste intact", async () => {
    const text = { role: "user", content: "Bonjour" };
    const withImage = {
      role: "user",
      content: [
        { type: "text", text: "Que dit ce document ?" },
        { type: "image", data: PNG.data.toString("base64"), mimeType: "image/png" },
      ],
    };
    const { messages, replaced } = await replaceImages([text, withImage], (image) =>
      Promise.resolve(`lu : ${image.data.toString()}`),
    );
    expect(replaced).toBe(1);
    expect(messages[0]).toBe(text);
    expect(messages[1]).toEqual({
      role: "user",
      content: [
        { type: "text", text: "Que dit ce document ?" },
        { type: "text", text: "lu : fausse image" },
      ],
    });
    expect(withImage.content[1]!.type).toBe("image");
  });

  test("le cache : une seule demande par image, une erreur n'est pas gardée", async () => {
    const cache = new OcrCache(2);
    let calls = 0;
    const compute = () => Promise.resolve(`#${++calls}`);
    await expect(cache.get(PNG, compute)).resolves.toBe("#1");
    await expect(cache.get({ ...PNG }, compute)).resolves.toBe("#1");
    await expect(cache.get(PNG, () => Promise.reject(new Error("x")))).resolves.toBe("#1");
    const other = { data: Buffer.from("autre"), mimeType: "image/png" };
    await expect(cache.get(other, () => Promise.reject(new Error("panne")))).rejects.toThrow();
    await expect(cache.get(other, compute)).resolves.toBe("#2");
  });

  test("modèle sans vision : images en texte ; modèle de vision : rien ne change", async () => {
    const handler = ocrContextHandler(driver());
    const event = {
      messages: [
        {
          role: "toolResult",
          content: [{ type: "image", data: PNG.data.toString("base64"), mimeType: "image/png" }],
        },
      ],
    };
    await expect(handler(event, { model: { input: ["text", "image"] } })).resolves.toBeUndefined();
    await expect(handler(event, { model: undefined })).resolves.toBeUndefined();
    const result = await handler(event, { model: { input: ["text"] } });
    expect(firstText(result?.messages)).toContain("texte de fausse image");
    // Désactivé, ou non réglé : rien ne change.
    await expect(
      ocrContextHandler(driver({ automatic: () => false }))(event, { model: { input: ["text"] } }),
    ).resolves.toBeUndefined();
    // Une panne devient une note pour le modèle, pas un échec du tour.
    const failed = await ocrContextHandler(
      driver({ recognize: () => Promise.reject(new Error("service injoignable")) }),
    )(event, { model: { input: ["text"] } });
    expect(firstText(failed?.messages)).toContain("service injoignable");
  });

  test("ocr_read : fichiers du dossier de la discussion ou accordés seulement", async () => {
    const root = await mkdtemp(join(tmpdir(), "jarvis-ocr-"));
    const cwd = join(root, "discussion");
    const granted = join(root, "accorde");
    const outside = join(root, "ailleurs");
    for (const folder of [cwd, granted, outside]) await mkdir(folder);
    await writeFile(join(cwd, "scan.png"), "image A");
    await writeFile(join(granted, "facture.pdf"), "%PDF");
    await writeFile(join(outside, "secret.png"), "image B");
    await symlink(join(outside, "secret.png"), join(cwd, "lien.png"));
    await writeFile(join(cwd, "notes.txt"), "texte");

    await expect(resolveOcrFile(cwd, "scan.png", [])).resolves.toMatchObject({
      mimeType: "image/png",
    });
    await expect(
      resolveOcrFile(cwd, join(granted, "facture.pdf"), [granted]),
    ).resolves.toMatchObject({ mimeType: "application/pdf" });
    await expect(resolveOcrFile(cwd, join(outside, "secret.png"), [granted])).rejects.toThrow(
      "granted folder",
    );
    await expect(resolveOcrFile(cwd, "lien.png", [])).rejects.toThrow("granted folder");
    await expect(resolveOcrFile(cwd, "../ailleurs/secret.png", [])).rejects.toThrow(
      "granted folder",
    );
    await expect(resolveOcrFile(cwd, "notes.txt", [])).rejects.toThrow("PDF");

    const tool = createOcrTool(driver());
    const result = await tool.execute("id", { path: "scan.png" }, undefined, undefined, {
      cwd,
    } as never);
    expect(result.content[0]).toEqual({ type: "text", text: "texte de image A" });
    const unset = createOcrTool(driver({ available: () => false }));
    await expect(
      unset.execute("id", { path: "scan.png" }, undefined, undefined, { cwd } as never),
    ).rejects.toThrow(/OCR/);
  });

  test("un PDF rendu en pages PNG par pdftoppm", async () => {
    test.skip(!(await findProgram("pdftoppm")), "pdftoppm absent");
    const page = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] >>";
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
      page,
      page,
    ];
    let body = "%PDF-1.4\n";
    const offsets: number[] = [];
    objects.forEach((object, index) => {
      offsets.push(body.length);
      body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    });
    const xref = body.length;
    body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
    body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const folders: string[] = [];
    const rasterize = pdfRasterizer({
      wrap: (argv, folder) => {
        folders.push(folder);
        return argv;
      },
      unavailable: () => "absent",
    });
    const pages = await rasterize(Buffer.from(body, "latin1"));
    expect(pages).toHaveLength(2);
    expect(pages[0]!.mimeType).toBe("image/png");
    expect(pages[0]!.data.subarray(1, 4).toString()).toBe("PNG");
    // Le dossier temporaire est supprimé.
    await expect(stat(folders[0]!)).rejects.toThrow();
    await expect(
      pdfRasterizer({
        wrap: (argv) => argv,
        program: async () => undefined,
        unavailable: () => "absent",
      })(Buffer.from(body)),
    ).rejects.toThrow("absent");
  });
});
