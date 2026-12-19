/** Documents of the embedded office suite (issue #81): kinds, paths and formats. */
import { extname, normalize, relative, resolve, sep } from "node:path";

import type { OfficeDocumentKind, OfficeExportFormat } from "../../contracts/office-editor";

export const OFFICE_SCHEME = "jarvis-office";

export class OfficeEditorError extends Error {}

const KINDS: Readonly<Record<string, OfficeDocumentKind>> = {
  docx: "word",
  odt: "word",
  xlsx: "cell",
  ods: "cell",
  pptx: "slide",
  odp: "slide",
};

/** The Office Open XML format each document is converted through (and its empty template). */
export const OOXML_OF: Readonly<Record<string, "docx" | "xlsx" | "pptx">> = {
  docx: "docx",
  odt: "docx",
  xlsx: "xlsx",
  ods: "xlsx",
  pptx: "pptx",
  odp: "pptx",
};

export const OFFICE_EXTENSIONS = Object.keys(KINDS);

/** `rapport.docx` → `docx`; undefined for a type the suite does not edit. */
export function officeExtension(path: string): string | undefined {
  const ext = extname(path).slice(1).toLowerCase();
  return ext in KINDS ? ext : undefined;
}

export function officeKind(path: string): OfficeDocumentKind | undefined {
  const ext = officeExtension(path);
  return ext ? KINDS[ext] : undefined;
}

/** The formats a document of this kind can be written to. */
export function exportFormats(kind: OfficeDocumentKind): readonly OfficeExportFormat[] {
  if (kind === "word") return ["pdf", "docx", "odt"];
  if (kind === "cell") return ["pdf", "xlsx", "ods"];
  return ["pdf", "pptx", "odp"];
}

/**
 * The document the agent names: inside the discussion's folder, of a type the suite edits.
 * Returns the absolute path, or throws.
 */
export function resolveOfficePath(folder: string, input: string): string {
  const name = input.trim();
  if (!name) throw new OfficeEditorError("path is required.");
  const absolute = resolve(folder, normalize(name));
  const inside = relative(resolve(folder), absolute);
  if (inside === "" || inside.startsWith("..") || inside.startsWith(sep)) {
    throw new OfficeEditorError(`The document must be inside the discussion's folder: ${input}`);
  }
  if (!officeExtension(absolute)) {
    throw new OfficeEditorError(
      `The office suite edits ${OFFICE_EXTENSIONS.map((ext) => `.${ext}`).join(", ")} files: ${input}`,
    );
  }
  return absolute;
}

/** The export written next to the document: `budget.xlsx` → `budget.pdf`. */
export function officeExportPath(document: string, format: OfficeExportFormat): string {
  const ext = extname(document);
  return `${document.slice(0, document.length - ext.length)}.${format}`;
}
