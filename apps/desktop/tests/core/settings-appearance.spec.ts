import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  contrastRatio,
  themePresets,
  themeTokensFor,
  windowBackgroundFor,
  type ResolvedTheme,
} from "../../contracts/theme";
import {
  createNamedThread,
  desktopShortcut,
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedTranscriptMessages,
  waitForWorkspaceByPath,
} from "../helpers/electron-app";

test("toggles and restores window transparency", async () => {
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("appearance-transparency");
  let harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await expect.poll(() => hasTransparencyClass(window)).toBe(false);

    await window.keyboard.press(desktopShortcut(","));
    await expect(window.getByTestId("settings-surface")).toBeVisible();
    await window.getByRole("button", { name: "Appearance", exact: true }).click();

    const transparencyToggle = window.getByLabel("Window transparency");
    await expect(transparencyToggle).not.toBeChecked();
    await transparencyToggle.click();
    await expect.poll(async () => (await getDesktopState(window)).enableTransparency).toBe(true);
    await expect.poll(() => hasTransparencyClass(window)).toBe(true);
    await expect
      .poll(async () => {
        const persisted = JSON.parse(
          await readFile(join(userDataDir, "ui-state.json"), "utf8"),
        ) as {
          readonly enableTransparency?: unknown;
        };
        return persisted.enableTransparency;
      })
      .toBe(true);
  } finally {
    await harness.close();
  }

  harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await expect.poll(async () => (await getDesktopState(window)).enableTransparency).toBe(true);
    await expect.poll(() => hasTransparencyClass(window)).toBe(true);
    // Issue #48: without macOS's blur, the panes stay mostly opaque and the cards opaque.
    const tokens = await window.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return {
        unblurred: document.documentElement.classList.contains("transparency-unblurred"),
        main: style.getPropertyValue("--main").trim(),
        surface: style.getPropertyValue("--surface").trim(),
      };
    });
    if (process.platform !== "darwin") {
      expect(tokens.unblurred).toBe(true);
      expect(tokens.main).toMatch(/, 0\.92\)$/);
      expect(tokens.surface).not.toMatch(/rgba/);
    }
  } finally {
    await harness.close();
  }
});

test("selects and restores theme presets", async () => {
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("appearance-theme-preset");
  let harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await openAppearance(window);
    await window.getByRole("radio", { name: "Light", exact: true }).click();
    await selectThemePreset(window, "Catppuccin");
    await expect.poll(async () => (await getDesktopState(window)).themePresetId).toBe("catppuccin");
    await expectDerivedTokens(window, "catppuccin", "light");

    await selectThemePreset(window, "Tokyo Night");
    await window.getByRole("radio", { name: "Dark", exact: true }).click();
    await expect
      .poll(() => window.evaluate(() => document.documentElement.classList.contains("dark")))
      .toBe(true);
    await expectDerivedTokens(window, "tokyo-night", "dark");
    await expect.poll(() => rootCssVariable(window, "--accent")).toBe("#7aa2f7");
    // The native window colour follows the change too, so resizing never flashes.
    await expect
      .poll(() =>
        harness.electronApp.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]?.getBackgroundColor().toLowerCase(),
        ),
      )
      .toBe(windowBackgroundFor("tokyo-night", "dark"));
  } finally {
    await harness.close();
  }

  harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await expect.poll(() => rootThemePreset(window)).toBe("tokyo-night");
    await expectDerivedTokens(window, "tokyo-night", "dark");
    await expect
      .poll(async () => {
        const persisted = JSON.parse(
          await readFile(join(userDataDir, "ui-state.json"), "utf8"),
        ) as {
          readonly themeMode?: unknown;
          readonly themePresetId?: unknown;
        };
        return `${persisted.themeMode}:${persisted.themePresetId}`;
      })
      .toBe("dark:tokyo-night");
  } finally {
    await harness.close();
  }
});

test("every preset recolours the same design instead of restyling it", async () => {
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("appearance-one-design");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await createNamedThread(window, "Preset assertion thread");
    await seedTranscriptMessages(harness, window, {
      count: 1,
      textFactory: () =>
        'Preset assertion surface with `inline code`.\n\n```ts\nconst surface = "workbench";\n```',
    });
    await expect(window.getByTestId("transcript")).toContainText("inline code");

    for (const variant of ["light", "dark"] as const) {
      for (const preset of themePresets) {
        await openAppearance(window);
        await window
          .getByRole("radio", { name: variant === "light" ? "Light" : "Dark", exact: true })
          .click();
        await selectThemePreset(window, preset.name);
        await expect(window.getByLabel("Color preset")).toHaveValue(preset.id);
        await expectDerivedTokens(window, preset.id, variant);
        await window.getByRole("button", { name: "Back to app" }).click();
        await expect(window.locator(".main")).toBeVisible();
        await expectSameDesign(window);
      }
    }
  } finally {
    await harness.close();
  }
});

async function openAppearance(window: Page): Promise<void> {
  await window.keyboard.press(desktopShortcut(","));
  await expect(window.getByTestId("settings-surface")).toBeVisible();
  await window.getByRole("button", { name: "Appearance", exact: true }).click();
}

async function hasTransparencyClass(window: Page): Promise<boolean> {
  return window.evaluate(() => document.documentElement.classList.contains("enable-transparency"));
}

async function rootThemePreset(window: Page): Promise<string | undefined> {
  return window.evaluate(() => document.documentElement.dataset.themePreset);
}

async function rootCssVariable(window: Page, name: string): Promise<string> {
  return window.evaluate(
    (tokenName) => getComputedStyle(document.documentElement).getPropertyValue(tokenName).trim(),
    name,
  );
}

/** The page's tokens are exactly what the preset's seed derives. */
async function expectDerivedTokens(
  window: Page,
  presetId: (typeof themePresets)[number]["id"],
  variant: ResolvedTheme,
): Promise<void> {
  const expected = themeTokensFor(presetId, variant);
  for (const name of ["--main", "--sidebar", "--surface", "--line", "--muted-icon", "--accent"]) {
    await expect
      .poll(() => rootCssVariable(window, name), name)
      .toBe(expected[name as `--${string}`]);
  }
}

async function resolveColor(window: Page, value: string): Promise<string> {
  return window.evaluate((cssValue) => {
    const probe = document.createElement("div");
    probe.style.backgroundColor = cssValue;
    document.body.append(probe);
    const resolved = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return resolved;
  }, value);
}

async function elementCssProperty(
  window: Page,
  selector: string,
  property: string,
): Promise<string> {
  return window.evaluate(
    ({ targetSelector, targetProperty }) => {
      const element = document.querySelector<HTMLElement>(targetSelector);
      if (!element) {
        throw new Error(`Missing element for selector ${targetSelector}`);
      }
      return getComputedStyle(element).getPropertyValue(targetProperty).trim();
    },
    { targetSelector: selector, targetProperty: property },
  );
}

/** Each surface reads the same token in every preset, as Default does. */
async function expectSameDesign(window: Page): Promise<void> {
  const surfaces: readonly (readonly [selector: string, property: string, token: string])[] = [
    [".main", "background-color", "var(--main)"],
    [".sidebar", "background-color", "var(--sidebar)"],
    [".topbar", "background-color", "var(--main)"],
    [".session-row--active", "background-color", "var(--overlay-active)"],
    [".composer__surface", "background-color", "var(--surface)"],
    [".message__content pre", "background-color", "var(--code-block-bg)"],
  ];
  for (const [selector, property, token] of surfaces) {
    await expect
      .poll(() => elementCssProperty(window, selector, property), selector)
      .toBe(await resolveColor(window, token));
  }
}

async function selectThemePreset(window: Page, name: string): Promise<void> {
  await window.getByLabel("Color preset").selectOption({ label: name });
}

// Issues #69 and #70: every setting shows at once, is kept, and a preset travels as a file.
test("appearance settings and presets apply, persist, and move between computers", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("appearance-settings");
  const options = { initialWorkspaces: [workspacePath], testMode: "background" } as const;
  const settings = async (window: Page) => (await getDesktopState(window)).appearance.settings;
  let harness = await launchDesktop(userDataDir, options);
  try {
    const window = await harness.firstWindow();
    await openAppearance(window);
    const preset = (name: string) => window.getByRole("button", { name, exact: true });
    await expect(preset("Fir")).toHaveAttribute("aria-pressed", "true");

    await preset("Reading").click();
    await expect(preset("Reading")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => rootCssVariable(window, "--chat-size")).toBe("19px");
    await expect.poll(() => rootCssVariable(window, "--conversation-width")).toBe("640px");
    const family = await window.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((font) => font.status === "loaded").map((f) => f.family);
    });
    // The font ships with Jarvis: nothing is fetched and nothing falls back.
    expect(family.join()).toContain("Atkinson Hyperlegible Next Variable");

    // A pale accent is darkened until it reads on the background.
    await window.getByLabel("Custom colour").fill("#f2d16b");
    await expect.poll(async () => (await settings(window)).accent).toBe("#f2d16b");
    const contrast = contrastRatio(
      await rootCssVariable(window, "--accent"),
      await rootCssVariable(window, "--main"),
    );
    expect(contrast).toBeGreaterThanOrEqual(4.5);
    await expect(window.getByTestId("settings-surface")).toContainText("Shade adjusted");

    await window.getByLabel("Code size", { exact: true }).fill("17");
    await expect.poll(() => rootCssVariable(window, "--code-size")).toBe("17px");
    await window.getByRole("button", { name: "Save as a preset" }).click();
    await window.getByLabel("Preset name").fill("Salle de réunion");
    await window.getByRole("button", { name: "Save", exact: true }).click();
    await expect(preset("Salle de réunion")).toHaveAttribute("aria-pressed", "true");

    const file = join(userDataDir, "preset.json");
    await harness.electronApp.evaluate(({ session }, path) => {
      // Stands in for the system's save dialog.
      session.defaultSession.once("will-download", (_event, item) => item.setSavePath(path));
    }, file);
    await window.getByRole("button", { name: "Export" }).click();
    await expect.poll(() => readFile(file, "utf8").catch(() => "")).toContain("Salle de réunion");
    await preset("Fir").click();
    await expect.poll(async () => (await settings(window)).codeSize).toBe(13);
    await window.getByTestId("appearance-import").setInputFiles(file);
    await expect.poll(async () => (await settings(window)).codeSize).toBe(17);
    await window
      .getByTestId("appearance-import")
      .setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") });
    await expect(window.getByRole("alert")).toContainText("not a Jarvis appearance preset");
  } finally {
    await harness.close();
  }

  harness = await launchDesktop(userDataDir, options);
  try {
    const window = await harness.firstWindow();
    await expect.poll(() => rootCssVariable(window, "--code-size")).toBe("17px");
    expect((await getDesktopState(window)).appearance.saved.length).toBeGreaterThanOrEqual(1);
  } finally {
    await harness.close();
  }
});
