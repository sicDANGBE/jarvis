import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { launchDesktop, makeUserDataDir, makeWorkspace } from "../helpers/electron-app";

// The configuration schema is installed next to jarvis-config.json; the configuration itself is
// never rewritten at startup.
test("installs the configuration schema without touching the configuration", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const config = '{\n  "$schema": "./jarvis-config.schema.json",\n  "systemPrompt": "mine"\n}\n';
  await writeFile(join(userDataDir, "jarvis-config.json"), config);
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [await makeWorkspace("config-schema")],
    testMode: "background",
  });
  try {
    await harness.firstWindow();
    const installed = await readFile(join(userDataDir, "jarvis-config.schema.json"), "utf8");
    const shipped = await readFile(
      join(__dirname, "..", "..", "resources", "jarvis-config.schema.json"),
      "utf8",
    );
    expect(installed).toBe(shipped);
    expect(await readFile(join(userDataDir, "jarvis-config.json"), "utf8")).toBe(config);
  } finally {
    await harness.close();
  }
});
