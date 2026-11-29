import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { detectDesktopTools } from "../../electron/jarvis/desktop-tools";

test("finds desktop programs on the PATH and reports the others missing (issue #43)", async () => {
  const bin = mkdtempSync(join(tmpdir(), "jarvis-tools-"));
  for (const program of ["chromium", "soffice"]) {
    writeFileSync(join(bin, program), "#!/bin/sh\n");
    chmodSync(join(bin, program), 0o755);
  }
  // Not executable: not counted.
  writeFileSync(join(bin, "drawio"), "");
  const tools = await detectDesktopTools({ PATH: bin }, "darwin");
  const byId = new Map(tools.map((tool) => [tool.id, tool]));
  expect(byId.get("browser")).toEqual({ id: "browser", state: "available", program: "chromium" });
  expect(byId.get("office")).toEqual({ id: "office", state: "available", program: "soffice" });
  expect(byId.get("drawio")?.state).toBe("missing");
  expect(byId.get("git")?.state).toBe("missing");
});
