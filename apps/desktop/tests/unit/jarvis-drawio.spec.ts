import { expect, test } from "@playwright/test";

import {
  editorUrl,
  exportPath,
  hostPage,
  resolveDiagramPath,
} from "../../electron/jarvis/drawio-editor";
import { riskClass } from "../../electron/jarvis/approvals";

test("a diagram is a .drawio file of the discussion's folder", () => {
  expect(resolveDiagramPath("/home/a/projet", "docs/schema.drawio")).toBe(
    "/home/a/projet/docs/schema.drawio",
  );
  for (const refused of ["../ailleurs.drawio", "/etc/passwd.drawio", "schema.svg", "", "."]) {
    expect(() => resolveDiagramPath("/home/a/projet", refused)).toThrow();
  }
  expect(exportPath("/home/a/projet/schema.drawio", "svg")).toBe("/home/a/projet/schema.svg");
  expect(exportPath("/home/a/projet/schema.drawio", "png")).toBe("/home/a/projet/schema.png");
});

test("the editor runs embedded and offline, without web services", () => {
  const params = new URL(`jarvis-drawio://app/${editorUrl("fr")}`).searchParams;
  for (const [name, value] of [
    ["embed", "1"],
    ["proto", "json"],
    ["offline", "1"],
    ["stealth", "1"],
    ["pwa", "0"],
    ["gapi", "0"],
    ["db", "0"],
    ["od", "0"],
    ["gh", "0"],
    ["gl", "0"],
    ["lang", "fr"],
  ]) {
    expect(params.get(name!)).toBe(value);
  }
  // The host page loads nothing from outside: only the editor's own scheme.
  const page = hostPage("en");
  expect(page).toContain("default-src 'none'");
  expect(page).toContain("frame-src jarvis-drawio:");
  expect(page).not.toMatch(/https?:\/\//);
});

test("opening and exporting a diagram write in the discussion's folder", () => {
  expect(riskClass("drawio_open")).toBe("write");
  expect(riskClass("drawio_export")).toBe("write");
});
