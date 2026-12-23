/**
 * Les pages d'un PDF numérisé en images (issue #45), pour un service d'OCR qui ne lit que des
 * images : `pdftoppm` (Poppler) du poste, s'il est installé, lancé dans le bac à sable sur une
 * copie du document dans un dossier temporaire.
 */
import { execFile } from "node:child_process";
import { access, constants, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";

import type { OcrDocument } from "./ocr";

const execFileAsync = promisify(execFile);

/** Au-delà, les pages suivantes ne sont pas lues : le texte dit où il s'arrête. */
export const PDF_MAX_PAGES = 30;

export async function findProgram(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | undefined> {
  for (const directory of (env.PATH ?? "").split(delimiter).filter(Boolean)) {
    const candidate = join(directory, name);
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch {
      // next
    }
  }
  return undefined;
}

export interface RasterizeDeps {
  /** L'argv dans le bac à sable, avec ce dossier en écriture. */
  readonly wrap: (argv: readonly string[], folder: string) => readonly string[];
  readonly program?: () => Promise<string | undefined>;
  readonly unavailable: () => string;
}

export function pdfRasterizer(deps: RasterizeDeps) {
  return async (pdf: Buffer, signal?: AbortSignal): Promise<readonly OcrDocument[]> => {
    const program = await (deps.program ?? (() => findProgram("pdftoppm")))();
    if (!program) throw new Error(deps.unavailable());
    const folder = await mkdtemp(join(tmpdir(), "jarvis-ocr-"));
    try {
      const input = join(folder, "document.pdf");
      await writeFile(input, pdf, { mode: 0o600 });
      const [command, ...args] = deps.wrap(
        [program, "-r", "150", "-png", "-l", String(PDF_MAX_PAGES), input, join(folder, "page")],
        folder,
      );
      await execFileAsync(command!, args, {
        timeout: 120_000,
        ...(signal ? { signal } : {}),
      });
      const pages = (await readdir(folder))
        .filter((name) => /^page-\d+\.png$/.test(name))
        .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
      if (pages.length === 0) throw new Error("PDF sans page lisible");
      return Promise.all(
        pages.map(async (name) => ({
          data: await readFile(join(folder, name)),
          mimeType: "image/png",
        })),
      );
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  };
}
