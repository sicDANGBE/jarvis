/**
 * Outils de la suite bureautique donnés à l'agent.
 *
 * - Issue #30 : convertir un document du dossier de la discussion avec LibreOffice.
 * - Issue #81 : ouvrir un document Word, Excel ou PowerPoint (ou OpenDocument) dans les éditeurs
 *   ONLYOFFICE que l'utilisateur voit, le lire, le modifier par l'API de construction d'ONLYOFFICE
 *   sous ses yeux, et l'exporter (PDF, autres formats) à côté.
 */
import type {
  ExtensionAPI,
  ExtensionFactory,
  ToolDefinition,
} from "@earendil-works/pi-coding-agent";

import { OFFICE_EXPORT_FORMATS, type OfficeExportFormat } from "../../contracts/office-editor";
import { mainT } from "../i18n/main-messages";
import { resolveOfficePath } from "./office-paths";
import { OFFICE_FORMATS, type OfficeFormat } from "./office-suite";

export interface OfficeDriver {
  /** Converts `path` (relative to `cwd`) and returns the written file. */
  convert(cwd: string, path: string, format: OfficeFormat): Promise<string>;
  /** The embedded editors (issue #81); absent when they are not shipped. */
  readonly editor?: OfficeEditorDriver;
}

export interface OfficeEditorDriver {
  open(path: string): Promise<unknown>;
  read(): Promise<string>;
  run(code: string): Promise<string>;
  export(format: OfficeExportFormat): Promise<string>;
  /** Shows the editor to the user. */
  reveal(): void;
}

const RUN_GUIDELINES = [
  "office_run executes JavaScript with the ONLYOFFICE Document Builder API object `Api` on the document open in the editor; the user sees each change, and the file is saved right after. `return` a value to read it back.",
  "Text documents: `const doc = Api.GetDocument(); const p = Api.CreateParagraph(); p.AddText('…'); doc.Push(p);` — `doc.GetElement(i)`, `doc.SearchAndReplace({ searchString: '{{nom}}', replaceString: 'Dupont' })`, `Api.CreateTable(cols, rows)`, `paragraph.SetStyle(doc.GetStyle('Heading 1'))`.",
  "Spreadsheets: `const sheet = Api.GetActiveSheet(); sheet.GetRange('B4').SetValue('=SUM(B2:B3)'); return sheet.GetRange('B4').GetValue();` — `Api.GetSheet('Nom')`, `range.SetNumberFormat('0.00')`, `range.SetBold(true)`, `Api.AddSheet('Nom')`.",
  "Presentations: `const pres = Api.GetPresentation(); const slide = Api.CreateSlide(); pres.AddSlide(slide);` — shapes with `Api.CreateShape('rect', width, height, Api.CreateNoFill(), Api.CreateStroke(0, Api.CreateNoFill()))`, text through `shape.GetDocContent().GetElement(0).AddText('…')`, sizes in EMU (1 cm = 360000).",
  "Read the document with office_read before changing it; to fill a template, replace its placeholders with SearchAndReplace.",
];

function stringParam(params: unknown, name: string): string {
  const raw =
    typeof params === "object" && params !== null
      ? (params as Record<string, unknown>)[name]
      : undefined;
  return typeof raw === "string" ? raw : "";
}

function editorTools(
  editor: OfficeEditorDriver,
): readonly ToolDefinition<any, OfficeToolDetails>[] {
  return [
    {
      name: "office_open",
      label: mainT("tool.label.officeOpen"),
      description:
        "Open a Word (.docx), Excel (.xlsx), PowerPoint (.pptx) or OpenDocument (.odt, .ods, .odp) file of the discussion's folder in the office suite the user sees (an empty one is created if the file does not exist). The user's edits are saved to the same file.",
      promptSnippet:
        "office_open: show a docx, xlsx or pptx to the user in the office suite, to read and edit it.",
      promptGuidelines: RUN_GUIDELINES,
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "The document, in the discussion's folder." },
        },
        required: ["path"],
      },
      async execute(_id, params, _signal, _onUpdate, ctx) {
        const path = resolveOfficePath(ctx.cwd, stringParam(params, "path"));
        await editor.open(path);
        editor.reveal();
        return {
          content: [
            { type: "text", text: `Opened ${path} in the office suite, shown to the user.` },
          ],
          details: { path },
        };
      },
    },
    {
      name: "office_read",
      label: mainT("tool.label.officeRead"),
      description:
        "Read the document open in the office suite as JSON: paragraphs and tables of a text document, cells (value and formula) of each sheet, text of each slide.",
      parameters: { type: "object", properties: {} },
      async execute() {
        const text = await editor.read();
        return { content: [{ type: "text", text }], details: {} };
      },
    },
    {
      name: "office_run",
      label: mainT("tool.label.officeRun"),
      description:
        "Change the document open in the office suite with a script of the ONLYOFFICE Document Builder API (`Api`), under the user's eyes; the file is saved afterwards. Returns what the script returns.",
      parameters: {
        type: "object",
        properties: {
          code: {
            type: "string",
            description: "JavaScript body using `Api`; may `return` a JSON-serializable value.",
          },
        },
        required: ["code"],
      },
      async execute(_id, params) {
        const result = await editor.run(stringParam(params, "code"));
        return {
          content: [{ type: "text", text: result ? `Done. Result: ${result}` : "Done." }],
          details: {},
        };
      },
    },
    {
      name: "office_export",
      label: mainT("tool.label.officeExport"),
      description:
        "Write the document open in the office suite as PDF or another office format (docx, odt, xlsx, ods, pptx, odp), next to it.",
      parameters: {
        type: "object",
        properties: { format: { type: "string", enum: [...OFFICE_EXPORT_FORMATS] } },
        required: ["format"],
      },
      async execute(_id, params) {
        const raw = stringParam(params, "format");
        if (!(OFFICE_EXPORT_FORMATS as readonly string[]).includes(raw)) {
          throw new Error(`format must be one of: ${OFFICE_EXPORT_FORMATS.join(", ")}.`);
        }
        const path = await editor.export(raw as OfficeExportFormat);
        return { content: [{ type: "text", text: `Wrote ${path}.` }], details: { path } };
      },
    },
  ];
}

type OfficeToolDetails = { readonly path?: string };

export function createOfficeTools(
  office: OfficeDriver,
): readonly ToolDefinition<any, OfficeToolDetails>[] {
  const convertTool: ToolDefinition<any, OfficeToolDetails> = {
    name: "office_convert",
    label: mainT("tool.label.officeConvert"),
    description:
      "Convert a document of the discussion's folder with the office suite (LibreOffice): to PDF, Word (docx), OpenDocument (odt, ods, odp), Excel (xlsx), PowerPoint (pptx), HTML or text. The result is written next to the source.",
    promptSnippet: "office_convert: turn a document into PDF, docx, xlsx, pptx… with LibreOffice.",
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
  };
  return office.editor ? [convertTool, ...editorTools(office.editor)] : [convertTool];
}

export function createOfficeExtension(office: OfficeDriver): ExtensionFactory {
  return (pi: ExtensionAPI) => {
    for (const tool of createOfficeTools(office)) pi.registerTool(tool);
  };
}
