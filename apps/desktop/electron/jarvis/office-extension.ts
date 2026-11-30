/**
 * Outil de la suite bureautique donné à l'agent (issue #30) : convertir un document du dossier de
 * la discussion (PDF, DOCX, ODT, XLSX, ODS, PPTX, ODP, HTML, texte), avec LibreOffice.
 */
import type {
  ExtensionAPI,
  ExtensionFactory,
  ToolDefinition,
} from "@earendil-works/pi-coding-agent";

import { mainT } from "../i18n/main-messages";
import { OFFICE_FORMATS, type OfficeFormat } from "./office-suite";

export interface OfficeDriver {
  /** Converts `path` (relative to `cwd`) and returns the written file. */
  convert(cwd: string, path: string, format: OfficeFormat): Promise<string>;
}

type OfficeToolDetails = { readonly path?: string };

export function createOfficeTools(
  office: OfficeDriver,
): readonly ToolDefinition<any, OfficeToolDetails>[] {
  return [
    {
      name: "office_convert",
      label: mainT("tool.label.officeConvert"),
      description:
        "Convert a document of the discussion's folder with the office suite (LibreOffice): to PDF, Word (docx), OpenDocument (odt, ods, odp), Excel (xlsx), PowerPoint (pptx), HTML or text. The result is written next to the source.",
      promptSnippet:
        "office_convert: turn a document into PDF, docx, xlsx, pptx… with LibreOffice.",
      promptGuidelines: [
        "To create a document, write it first (HTML for a formatted text, CSV for a table, Markdown or text), then convert it with office_convert.",
        "Existing office files (docx, xlsx, odt…) can be converted too, for example to PDF.",
      ],
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "The document, in the discussion's folder." },
          format: { type: "string", enum: [...OFFICE_FORMATS] },
        },
        required: ["path", "format"],
      },
      async execute(_id, params, _signal, _onUpdate, ctx) {
        const raw =
          typeof params === "object" && params !== null ? (params as Record<string, unknown>) : {};
        const path = typeof raw.path === "string" ? raw.path : "";
        const format = (OFFICE_FORMATS as readonly unknown[]).includes(raw.format)
          ? (raw.format as OfficeFormat)
          : undefined;
        if (!format) throw new Error(`format must be one of: ${OFFICE_FORMATS.join(", ")}.`);
        const output = await office.convert(ctx.cwd, path, format);
        return { content: [{ type: "text", text: `Wrote ${output}.` }], details: { path: output } };
      },
    },
  ];
}

export function createOfficeExtension(office: OfficeDriver): ExtensionFactory {
  return (pi: ExtensionAPI) => {
    for (const tool of createOfficeTools(office)) pi.registerTool(tool);
  };
}
