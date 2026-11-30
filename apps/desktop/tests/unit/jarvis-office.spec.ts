import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { riskClass } from "../../electron/jarvis/approvals";
import {
  convertArgv,
  convertedPath,
  findOfficeSuite,
  resolveOfficeInput,
} from "../../electron/jarvis/office-suite";

test("the user's suite comes first; a chosen program that is gone is not replaced", async () => {
  const present = new Set(["/usr/bin/soffice", "/home/a/LibreOffice/program/soffice"]);
  const exists = async (path: string) => present.has(path);
  const env = { PATH: "/usr/local/bin:/usr/bin" };
  expect(
    await findOfficeSuite({ configured: "/home/a/LibreOffice/program/soffice", env, exists }),
  ).toEqual({ program: "/home/a/LibreOffice/program/soffice", source: "setting" });
  expect(await findOfficeSuite({ configured: "", env, exists })).toEqual({
    program: "/usr/bin/soffice",
    source: "detected",
  });
  expect(await findOfficeSuite({ configured: "/opt/gone/soffice", env, exists })).toBeUndefined();
  expect(
    await findOfficeSuite({ configured: "", env: { PATH: "/nothing" }, platform: "linux", exists }),
  ).toBeUndefined();
});

test("only a document of the discussion's folder is converted", async () => {
  const folder = await mkdtemp(join(tmpdir(), "jarvis-office-"));
  await writeFile(join(folder, "note.txt"), "x");
  expect(await resolveOfficeInput(folder, "note.txt")).toBe(join(folder, "note.txt"));
  for (const refused of ["../note.txt", "/etc/passwd", "absent.txt", ""]) {
    await expect(resolveOfficeInput(folder, refused)).rejects.toThrow();
  }
});

test("the conversion runs headless, with Jarvis's own profile, next to the source", () => {
  const argv = convertArgv({
    program: "/usr/bin/soffice",
    input: "/w/compte-rendu.html",
    format: "pdf",
    profile: "/tmp/profile",
  });
  expect(argv).toEqual([
    "/usr/bin/soffice",
    "--headless",
    "--norestore",
    "--nolockcheck",
    "--nologo",
    "--nodefault",
    "-env:UserInstallation=file:///tmp/profile",
    "-env:UNO_SHARED_PACKAGES_CACHE=file:///tmp/profile/shared-packages",
    "--convert-to",
    "pdf:writer_web_pdf_Export",
    "--outdir",
    "/w",
    "/w/compte-rendu.html",
  ]);
  expect(convertArgv({ program: "s", input: "/w/t.csv", format: "xlsx", profile: "/p" })).toContain(
    "xlsx:Calc MS Excel 2007 XML",
  );
  expect(convertedPath("/w/compte-rendu.html", "docx")).toBe("/w/compte-rendu.docx");
  expect(riskClass("office_convert")).toBe("write");
});
