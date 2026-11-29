import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
} from "../helpers/electron-app";

// Issue #43: managed settings and the local configuration are handled from Settings › Application.
test("controls the harness and edits the configuration from the application", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir();
  const configPath = join(userDataDir, "jarvis-config.json");
  await writeFile(
    configPath,
    JSON.stringify({ settings: { "traces.internet.upload": { value: true, locked: true } } }),
  );
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [await makeWorkspace("application-settings")],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await window.keyboard.press(desktopShortcut(","));
    const surface = window.getByTestId("settings-surface");
    await surface.getByRole("button", { name: "Application", exact: true }).click();
    await expect(surface).toContainText("Configuration in effect");

    // A setting the user may change is saved; a locked one cannot be changed.
    const internet = surface.getByRole("switch", { name: "Internet access" });
    await expect(internet).not.toBeChecked();
    await internet.click();
    await expect(internet).toBeChecked();
    await expect
      .poll(async () => readFile(join(userDataDir, "jarvis-settings.json"), "utf8"))
      .toContain('"network.internet": true');
    const upload = surface.getByRole("switch", { name: "Send Internet traces" });
    await expect(upload).toBeChecked();
    await expect(upload).toBeDisabled();
    await expect(surface).toContainText("Locked by the agency.");

    // An invalid configuration is refused and the file is left untouched.
    const editor = surface.getByRole("textbox", { name: "Configuration file" });
    await editor.fill('{ "egress": { "mode": "everywhere" } }');
    await surface.getByRole("button", { name: "Save", exact: true }).click();
    await expect(surface.getByRole("alert")).toContainText("egress.mode");
    expect(await readFile(configPath, "utf8")).toContain("traces.internet.upload");

    // A valid one is saved as typed, the previous one is kept, and a restart is offered.
    const next = '{\n  "$schema": "./jarvis-config.schema.json",\n  "systemPrompt": "Agence"\n}\n';
    await editor.fill(next);
    await surface.getByRole("button", { name: "Check", exact: true }).click();
    await expect(surface).toContainText("The configuration is valid.");
    await surface.getByRole("button", { name: "Save", exact: true }).click();
    await expect(surface.getByRole("button", { name: "Restart Jarvis" })).toBeVisible();
    expect(await readFile(configPath, "utf8")).toBe(next);
    expect(await readFile(`${configPath}.bak`, "utf8")).toContain("traces.internet.upload");
  } finally {
    await harness.close();
  }
});
