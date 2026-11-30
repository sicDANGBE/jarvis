/**
 * Outils draw.io donnés à l'agent (issue #29) : ouvrir un diagramme `.drawio` du dossier de la
 * discussion dans l'éditeur que l'utilisateur voit, et l'exporter en SVG ou PNG à côté.
 *
 * L'agent écrit le diagramme lui-même (XML draw.io, outil `write`), puis l'ouvre : l'utilisateur
 * le retouche dans l'éditeur, qui enregistre chaque modification dans le même fichier.
 */
import type {
  ExtensionAPI,
  ExtensionFactory,
  ToolDefinition,
} from "@earendil-works/pi-coding-agent";

import type { DrawioExportFormat } from "../../contracts/drawio";
import { mainT } from "../i18n/main-messages";
import { resolveDiagramPath } from "./drawio-editor";

export interface DrawioDriver {
  open(path: string): Promise<unknown>;
  export(format: DrawioExportFormat): Promise<string>;
  /** Shows the editor to the user. */
  reveal(): void;
}

type DrawioToolDetails = { readonly path?: string };

export function createDrawioTools(
  editor: DrawioDriver,
): readonly ToolDefinition<any, DrawioToolDetails>[] {
  return [
    {
      name: "drawio_open",
      label: mainT("tool.label.drawioOpen"),
      description:
        "Open a .drawio diagram of the discussion's folder in the draw.io editor the user sees (an empty one is created if the file does not exist). The user's edits are saved to the same file.",
      promptSnippet: "drawio_open: show a .drawio diagram to the user in the draw.io editor.",
      promptGuidelines: [
        "To draw a diagram, write the draw.io XML (<mxfile>…</mxfile>) to a .drawio file with the write tool, then open it with drawio_open.",
        "The editor works offline; drawio_export writes an SVG or PNG next to the diagram.",
      ],
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Path of the .drawio file, in the discussion's folder.",
          },
        },
        required: ["path"],
      },
      async execute(_id, params, _signal, _onUpdate, ctx) {
        const raw =
          typeof params === "object" && params !== null
            ? (params as Record<string, unknown>).path
            : undefined;
        const path = resolveDiagramPath(ctx.cwd, typeof raw === "string" ? raw : "");
        await editor.open(path);
        editor.reveal();
        return {
          content: [
            { type: "text", text: `Opened ${path} in the draw.io editor, shown to the user.` },
          ],
          details: { path },
        };
      },
    },
    {
      name: "drawio_export",
      label: mainT("tool.label.drawioExport"),
      description:
        "Export the diagram open in the draw.io editor as SVG (default) or PNG, next to the .drawio file.",
      parameters: {
        type: "object",
        properties: { format: { type: "string", enum: ["svg", "png"] } },
      },
      async execute(_id, params) {
        const raw =
          typeof params === "object" && params !== null
            ? (params as Record<string, unknown>).format
            : undefined;
        const format: DrawioExportFormat = raw === "png" ? "png" : "svg";
        const path = await editor.export(format);
        return { content: [{ type: "text", text: `Exported ${path}.` }], details: { path } };
      },
    },
  ];
}

export function createDrawioExtension(editor: DrawioDriver): ExtensionFactory {
  return (pi: ExtensionAPI) => {
    for (const tool of createDrawioTools(editor)) pi.registerTool(tool);
  };
}
