/**
 * Reconnaissance de texte donnée à l'agent (issue #45) :
 *
 * - l'outil `ocr_read` lit le texte d'une image ou d'un PDF numérisé d'un dossier accordé ;
 * - pour un modèle qui ne lit pas les images, chaque image du contexte (jointe par l'utilisateur
 *   ou rendue par un outil) lui parvient sous la forme de son texte reconnu. La transcription
 *   n'est pas modifiée : le remplacement est refait à chaque appel, depuis un cache.
 */
import { readFile, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";

import type {
  ExtensionAPI,
  ExtensionFactory,
  ToolDefinition,
} from "@earendil-works/pi-coding-agent";

import { mainT } from "../i18n/main-messages";
import {
  OCR_IMAGE_TYPES,
  OCR_MAX_BYTES,
  ocrReplacement,
  replaceImages,
  type OcrDocument,
} from "./ocr";

export interface OcrDriver {
  /** Un service et un modèle sont réglés. */
  available(): boolean;
  /** Les images passent en texte pour les modèles sans vision. */
  automatic(): boolean;
  recognize(document: OcrDocument, signal?: AbortSignal): Promise<string>;
  /** Dossiers accordés en plus de celui de la discussion. */
  folders(): readonly string[];
}

/** Au-delà, le texte est coupé : un document reste lisible par morceaux avec d'autres outils. */
const MAX_TEXT = 100_000;

function inside(folder: string, path: string): boolean {
  const rest = relative(folder, path);
  return rest === "" || (!rest.startsWith("..") && !isAbsolute(rest) && !rest.startsWith(sep));
}

/** Le fichier demandé, s'il est dans le dossier de la discussion ou un dossier accordé. */
export async function resolveOcrFile(
  cwd: string,
  input: string,
  folders: readonly string[],
): Promise<{ readonly path: string; readonly mimeType: string }> {
  const name = input.trim();
  if (!name) throw new Error("path is required.");
  const ext = extname(name).slice(1).toLowerCase();
  const mimeType = ext === "pdf" ? "application/pdf" : OCR_IMAGE_TYPES[ext];
  if (!mimeType) {
    throw new Error(
      `ocr_read reads images (${Object.keys(OCR_IMAGE_TYPES).join(", ")}) and PDF files: ${input}`,
    );
  }
  const path = await realpath(resolve(cwd, name)).catch(() => {
    throw new Error(`No such file: ${input}`);
  });
  const allowed = await Promise.all(
    [cwd, ...folders].map((folder) => realpath(folder).catch(() => resolve(folder))),
  );
  if (!allowed.some((folder) => inside(folder, path))) {
    throw new Error(`The file must be in the discussion's folder or a granted folder: ${input}`);
  }
  return { path, mimeType };
}

type OcrToolDetails = { readonly path?: string; readonly characters?: number };

export function createOcrTool(driver: OcrDriver): ToolDefinition<any, OcrToolDetails> {
  return {
    name: "ocr_read",
    label: mainT("tool.label.ocrRead"),
    description:
      "Read the text of an image (png, jpg, webp, tiff…) or of a scanned PDF with the text-recognition (OCR) service set in Jarvis. Returns the text as Markdown.",
    promptSnippet: "ocr_read: the text of an image or a scanned PDF (OCR).",
    promptGuidelines: [
      "Use ocr_read for scanned documents, photos of documents and screenshots, when the text cannot be read otherwise (a PDF with a text layer is read faster as text).",
    ],
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "The image or PDF, in the discussion's folder or a granted folder.",
        },
      },
      required: ["path"],
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      if (!driver.available()) throw new Error(mainT("ocr.notConfigured"));
      const raw =
        typeof params === "object" && params !== null ? (params as Record<string, unknown>) : {};
      const { path, mimeType } = await resolveOcrFile(
        ctx.cwd,
        typeof raw.path === "string" ? raw.path : "",
        driver.folders(),
      );
      if ((await stat(path)).size > OCR_MAX_BYTES) {
        throw new Error(`The file is over ${OCR_MAX_BYTES / 1024 / 1024} MB: ${path}`);
      }
      const text = await driver.recognize({ data: await readFile(path), mimeType }, signal);
      const shown =
        text.length > MAX_TEXT
          ? `${text.slice(0, MAX_TEXT)}\n\n[… text cut at ${MAX_TEXT} characters]`
          : text;
      return {
        content: [{ type: "text", text: shown || "(no text found)" }],
        details: { path, characters: text.length },
      };
    },
  };
}

/** Pour un modèle sans vision : les images du contexte remplacées par leur texte. */
export function ocrContextHandler(driver: OcrDriver) {
  return async (
    event: { readonly messages: readonly unknown[] },
    ctx: {
      readonly model?: { readonly input?: readonly string[] } | undefined;
      readonly signal?: AbortSignal;
    },
  ): Promise<{ messages: any[] } | undefined> => {
    if (!ctx.model || ctx.model.input?.includes("image") !== false) return undefined;
    if (!driver.automatic() || !driver.available()) return undefined;
    const { messages, replaced } = await replaceImages(event.messages, async (image) => {
      try {
        return ocrReplacement(await driver.recognize(image, ctx.signal), mainT("ocr.imageText"));
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        return `[${mainT("ocr.imageFailed", { detail })}]`;
      }
    });
    return replaced > 0 ? { messages } : undefined;
  };
}

export function createOcrExtension(driver: OcrDriver): ExtensionFactory {
  return (pi: ExtensionAPI) => {
    pi.registerTool(createOcrTool(driver));
    const replace = ocrContextHandler(driver);
    pi.on("context", (event, ctx) => replace(event, ctx));
  };
}
