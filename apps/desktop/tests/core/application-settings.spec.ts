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
    // The network has its own page (issue #63); its choices are saved like any setting.
    await surface.getByRole("button", { name: "Network", exact: true }).click();
    const internet = surface.getByRole("switch", { name: "Internet access", exact: true });
    await expect(internet).not.toBeChecked();
    await internet.click();
    await expect(internet).toBeChecked();
    await expect
      .poll(async () => readFile(join(userDataDir, "jarvis-settings.json"), "utf8"))
      .toContain('"network.internet": true');
    await surface.getByRole("button", { name: "Application", exact: true }).click();
    await expect(surface).toContainText("Configuration in effect");
    // A setting locked by the agency cannot be changed.
    const upload = surface.getByRole("switch", { name: "Send Internet traces", exact: true });
    await expect(upload).toBeChecked();
    await expect(upload).toBeDisabled();
    await expect(surface).toContainText("Locked by the agency.");

    // The configuration is a form: tiles, chips, segmented choices and switches.
    await surface.getByRole("radio", { name: /Host list/ }).click();
    const hosts = surface.getByRole("textbox", { name: "Allowed hosts" });
    await hosts.fill("llm.example.org");
    await hosts.press("Enter");
    await surface
      .getByRole("group", { name: 'How "Internet access" is administered' })
      .getByRole("button", { name: "Imposed" })
      .click();
    await surface.getByRole("switch", { name: '"Internet access" value' }).click();
    await surface.getByRole("switch", { name: "Use the agency gateway" }).click();
    await surface.getByRole("textbox", { name: "Address" }).fill("https://llm.example.org/v1");
    await surface.getByRole("textbox", { name: "Model 1 identifier" }).fill("mistral");
    await surface.getByRole("textbox", { name: "Model 1 context" }).fill("131072");
    await surface.getByRole("switch", { name: "Restrict models" }).click();
    await surface.getByRole("combobox", { name: "Default model" }).selectOption("agence:mistral");
    await surface.getByRole("button", { name: "Save", exact: true }).click();
    await expect(surface.getByRole("button", { name: "Restart Jarvis" })).toBeVisible();
    const saved = JSON.parse(await readFile(configPath, "utf8")) as Record<string, unknown>;
    expect(saved).toMatchObject({
      egress: { mode: "allowlist", hosts: ["llm.example.org"] },
      settings: {
        "network.internet": { value: true },
        "traces.internet.upload": { value: true, locked: true },
      },
      llm: {
        baseUrl: "https://llm.example.org/v1",
        models: [{ id: "mistral", contextWindow: 131072 }],
      },
      models: { allowed: ["agence:*"], default: "agence:mistral" },
    });
    expect(await readFile(`${configPath}.bak`, "utf8")).not.toContain("allowlist");

    // An invalid configuration typed in the advanced editor is refused and not written.
    await surface.getByText("Advanced JSON").click();
    await surface
      .getByRole("textbox", { name: "Configuration file" })
      .fill('{ "egress": { "mode": "everywhere" } }');
    await surface.getByRole("button", { name: "Save", exact: true }).click();
    await expect(surface.getByRole("alert")).toContainText("egress.mode");
    expect(await readFile(configPath, "utf8")).toContain("allowlist");
  } finally {
    await harness.close();
  }
});

// Issue #43: the agent's tools and the desktop programs found on this computer, with their state.
test("lists the agent's tools and the programs on this computer", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir();
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [await makeWorkspace("application-tools")],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await window.keyboard.press(desktopShortcut(","));
    const surface = window.getByTestId("settings-surface");
    await surface.getByRole("button", { name: "Application", exact: true }).click();
    await expect(surface).toContainText("Agent tools");
    await expect(surface).toContainText("Runs shell commands in the conversation's folder.");
    await expect(surface).toContainText("Programs on this computer");
    await expect(surface).toContainText("Office suite");
    // git runs the test suite, so it is on the PATH.
    await expect(surface).toContainText("Found: git.");
    await expect(surface.getByTestId("tool-state").first()).toHaveText("Available");
  } finally {
    await harness.close();
  }
});
