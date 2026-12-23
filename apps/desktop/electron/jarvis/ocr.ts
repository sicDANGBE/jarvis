/**
 * Reconnaissance de texte (issue #45, décision D18) : le texte d'une image ou d'un document
 * numérisé, extrait par un service configuré, appelé depuis le process main donc par la
 * passerelle réseau. Deux protocoles :
 *
 * - `chat` : `POST /v1/chat/completions` d'un modèle de vision servi en compatible OpenAI (vLLM
 *   avec olmOCR, Nanonets-OCR, dots.ocr, Qwen2.5-VL…), une image par demande ;
 * - `mistral` : `POST /v1/ocr` au format de Mistral OCR, qui accepte aussi les PDF.
 */
import { createHash } from "node:crypto";

import type { OcrProtocol } from "../../contracts/ocr";
import { baseUrl, networkErrorMessage } from "./dictation";

export { OCR_PROTOCOLS, type OcrProtocol } from "../../contracts/ocr";

export interface OcrConfig {
  readonly url: string;
  readonly protocol: OcrProtocol;
  readonly model: string;
  /** Consigne du protocole `chat` ; vide : celle de Jarvis. */
  readonly prompt: string;
  readonly apiKey?: string;
}

/** Une image ou un PDF à lire. */
export interface OcrDocument {
  readonly data: Buffer;
  readonly mimeType: string;
}

export const OCR_DEFAULT_PROMPT =
  "Transcris tout le texte de cette image, dans l'ordre de lecture, en Markdown (tableaux compris). Ne réponds que par le texte, sans commentaire ; s'il n'y a aucun texte, réponds par une ligne vide.";

/** Un document au-delà ne part pas : ni une photo, ni un scan raisonnable. */
export const OCR_MAX_BYTES = 20 * 1024 * 1024;

export const OCR_IMAGE_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
};

export function chatCompletionsUrl(url: string): string {
  return `${baseUrl(url).replace(/\/(chat\/completions|ocr)$/, "")}/chat/completions`;
}

export function mistralOcrUrl(url: string): string {
  return `${baseUrl(url).replace(/\/(chat\/completions|ocr)$/, "")}/ocr`;
}

function dataUrl(document: OcrDocument): string {
  return `data:${document.mimeType};base64,${document.data.toString("base64")}`;
}

async function postJson(
  url: string,
  body: unknown,
  config: OcrConfig,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    throw new Error(networkErrorMessage(error));
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new Error(`HTTP ${response.status}${detail ? ` : ${detail}` : ""}`);
  }
  return response.json();
}

/** Le texte d'une image par un modèle de vision (`chat`). */
async function chatOcr(
  config: OcrConfig,
  image: OcrDocument,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<string> {
  const body = (await postJson(
    chatCompletionsUrl(config.url),
    {
      model: config.model,
      temperature: 0,
      messages: [
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: dataUrl(image) } },
            { type: "text", text: config.prompt || OCR_DEFAULT_PROMPT },
          ],
        },
      ],
    },
    config,
    fetchImpl,
    signal,
  )) as { choices?: { message?: { content?: unknown } }[] };
  const content = body.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error("réponse sans texte");
  return content.trim();
}

/** Le texte d'une image ou d'un PDF au format Mistral OCR (`/v1/ocr`). */
async function mistralOcr(
  config: OcrConfig,
  document: OcrDocument,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<string> {
  const pdf = document.mimeType === "application/pdf";
  const body = (await postJson(
    mistralOcrUrl(config.url),
    {
      model: config.model,
      document: pdf
        ? { type: "document_url", document_url: dataUrl(document) }
        : { type: "image_url", image_url: dataUrl(document) },
    },
    config,
    fetchImpl,
    signal,
  )) as { pages?: { markdown?: unknown }[] };
  if (!Array.isArray(body.pages)) throw new Error("réponse sans pages");
  return body.pages
    .map((page) => (typeof page.markdown === "string" ? page.markdown.trim() : ""))
    .filter(Boolean)
    .join("\n\n");
}

export interface RecognizeOptions {
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
  /** Les pages d'un PDF en images, pour le protocole `chat` (pdftoppm). */
  readonly rasterize?: (pdf: Buffer, signal?: AbortSignal) => Promise<readonly OcrDocument[]>;
}

/** Le texte d'un document ; un PDF en `chat` passe page par page, s'il peut être rendu. */
export async function recognizeText(
  config: OcrConfig,
  document: OcrDocument,
  options: RecognizeOptions = {},
): Promise<string> {
  if (document.data.byteLength > OCR_MAX_BYTES) throw new Error("document trop volumineux");
  const fetchImpl = options.fetchImpl ?? fetch;
  if (config.protocol === "mistral") {
    return mistralOcr(config, document, fetchImpl, options.signal);
  }
  if (document.mimeType !== "application/pdf") {
    return chatOcr(config, document, fetchImpl, options.signal);
  }
  if (!options.rasterize) throw new Error("PDF illisible sans le protocole Mistral OCR");
  const pages = await options.rasterize(document.data, options.signal);
  const texts: string[] = [];
  for (const [index, page] of pages.entries()) {
    const text = await chatOcr(config, page, fetchImpl, options.signal);
    texts.push(pages.length > 1 ? `<!-- page ${index + 1} -->\n${text}` : text);
  }
  return texts.join("\n\n");
}

/** Le texte remis au modèle à la place d'une image qu'il ne lit pas. */
export function ocrReplacement(text: string, label: string): string {
  return text ? `[${label}]\n${text}` : `[${label}]\n(aucun texte)`;
}

interface Block {
  readonly type: string;
  readonly data?: unknown;
  readonly mimeType?: unknown;
}

/**
 * Les messages du contexte avec chaque image remplacée par son texte, pour un modèle sans
 * vision. Les messages sans image sont rendus tels quels (mêmes objets).
 */
export async function replaceImages<T>(
  messages: readonly T[],
  read: (image: OcrDocument) => Promise<string>,
): Promise<{ readonly messages: T[]; readonly replaced: number }> {
  let replaced = 0;
  const result: T[] = [];
  for (const message of messages) {
    const content = (message as { content?: unknown }).content;
    if (!Array.isArray(content) || !content.some((block: Block) => block?.type === "image")) {
      result.push(message);
      continue;
    }
    const next: unknown[] = [];
    for (const block of content as Block[]) {
      if (block?.type !== "image" || typeof block.data !== "string") {
        next.push(block);
        continue;
      }
      replaced += 1;
      next.push({
        type: "text",
        text: await read({
          data: Buffer.from(block.data, "base64"),
          mimeType: typeof block.mimeType === "string" ? block.mimeType : "image/png",
        }),
      });
    }
    result.push({ ...message, content: next } as T);
  }
  return { messages: result, replaced };
}

/** Le texte de chaque image n'est demandé qu'une fois (par empreinte), même d'un tour à l'autre. */
export class OcrCache {
  private readonly entries = new Map<string, Promise<string>>();

  constructor(private readonly limit = 200) {}

  get(document: OcrDocument, compute: () => Promise<string>): Promise<string> {
    const key = createHash("sha256").update(document.data).digest("hex");
    const known = this.entries.get(key);
    if (known) return known;
    const pending = compute().catch((error: unknown) => {
      this.entries.delete(key);
      throw error;
    });
    this.entries.set(key, pending);
    if (this.entries.size > this.limit) {
      this.entries.delete(this.entries.keys().next().value!);
    }
    return pending;
  }
}
