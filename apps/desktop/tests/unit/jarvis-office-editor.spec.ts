import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { riskClass } from "../../electron/jarvis/approvals";
import { createOfficeTools, type OfficeEditorDriver } from "../../electron/jarvis/office-extension";
import { officeHostPage } from "../../electron/jarvis/office-host-page";
import {
  exportFormats,
  officeExportPath,
  officeExtension,
  officeKind,
  resolveOfficePath,
} from "../../electron/jarvis/office-paths";

test("the suite edits Word, Excel, PowerPoint and OpenDocument files", () => {
  expect(officeKind("/w/Rapport.DOCX")).toBe("word");
  expect(officeKind("/w/notes.odt")).toBe("word");
  expect(officeKind("/w/budget.xlsx")).toBe("cell");
  expect(officeKind("/w/budget.ods")).toBe("cell");
  expect(officeKind("/w/revue.pptx")).toBe("slide");
  expect(officeKind("/w/revue.odp")).toBe("slide");
  expect(officeKind("/w/schema.drawio")).toBeUndefined();
  expect(officeExtension("/w/lettre.doc")).toBeUndefined();
  expect(exportFormats("cell")).toEqual(["pdf", "xlsx", "ods"]);
  expect(officeExportPath("/w/compte.rendu.docx", "pdf")).toBe("/w/compte.rendu.pdf");
});

test("only a document of the discussion's folder is opened", () => {
  const folder = "/home/a/projet";
  expect(resolveOfficePath(folder, "docs/lettre.docx")).toBe(join(folder, "docs/lettre.docx"));
  for (const refused of ["../lettre.docx", "/etc/lettre.docx", "notes.txt", "", "  "]) {
    expect(() => resolveOfficePath(folder, refused)).toThrow();
  }
});

test("reading is a read; opening, editing and exporting change files", () => {
  expect(riskClass("office_read")).toBe("read");
  expect(riskClass("office_open")).toBe("write");
  expect(riskClass("office_run")).toBe("write");
  expect(riskClass("office_export")).toBe("write");
});

test("the agent's tools drive the editor the user sees", async () => {
  const calls: string[] = [];
  const editor: OfficeEditorDriver = {
    open: async (path) => calls.push(`open ${path}`),
    read: async () => '{"kind":"word"}',
    run: async (code) => {
      calls.push(`run ${code}`);
      return "3";
    },
    export: async (format) => `/w/lettre.${format}`,
    reveal: () => calls.push("reveal"),
  };
  const tools = createOfficeTools({ convert: async () => "", editor });
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  expect([...byName.keys()]).toEqual([
    "office_convert",
    "office_open",
    "office_read",
    "office_run",
    "office_export",
  ]);
  const ctx = { cwd: "/w" } as never;
  await byName.get("office_open")!.execute("1", { path: "lettre.docx" }, undefined, undefined, ctx);
  expect(calls).toEqual(["open /w/lettre.docx", "reveal"]);
  const ran = await byName
    .get("office_run")!
    .execute("2", { code: "return 3;" }, undefined, undefined, ctx);
  expect(JSON.stringify(ran.content)).toContain("Result: 3");
  await expect(
    byName.get("office_export")!.execute("3", { format: "exe" }, undefined, undefined, ctx),
  ).rejects.toThrow();
  const exported = await byName
    .get("office_export")!
    .execute("4", { format: "pdf" }, undefined, undefined, ctx);
  expect(exported.details).toEqual({ path: "/w/lettre.pdf" });
  // Without the editors (a build without them), only the conversion remains.
  expect(createOfficeTools({ convert: async () => "" }).map((tool) => tool.name)).toEqual([
    "office_convert",
  ]);
});

test("the host page loads only local files and never a remote script", () => {
  const page = officeHostPage();
  expect(page).toContain('src="jarvis-office://app/jarvis-x2t/x2t.js"');
  expect(page).toContain('src="jarvis-office://app/web-apps/apps/api/documents/api.js"');
  expect(page).not.toMatch(/(src|href)="https?:/);
  expect(page).not.toContain("https://");
  expect(page).toContain("connect-src 'self' blob: data:");
});
