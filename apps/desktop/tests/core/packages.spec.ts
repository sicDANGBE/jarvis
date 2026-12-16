import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  createNamedThread,
  desktopShortcut,
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";

const MODELE = resolve(__dirname, "../../../../examples/packages/modele");

async function openPackages(window: Page) {
  await window.keyboard.press(desktopShortcut(","));
  await window.getByRole("button", { name: "Packages", exact: true }).click();
  await expect(window.locator(".view-header__title")).toHaveText("Packages");
  return window.getByTestId("settings-surface");
}

// Issue #75: the core alone at first; each function comes and goes without a restart.
test("a first installation starts with the core, and functions are added one by one", async () => {
  test.setTimeout(90_000);
  const harness = await launchDesktop(await makeUserDataDir(), {
    initialWorkspaces: [await makeWorkspace("packages-core")],
    testMode: "background",
    envOverrides: { JARVIS_TEST_BUILTIN_PACKAGES: "" },
  });
  try {
    const window = await harness.firstWindow();
    const terminal = () =>
      window.evaluate(async () => {
        const api = globalThis.window.piApp!;
        const id = (await api.getState()).selectedWorkspaceId;
        return api.createTerminalSession(id, "scope", { cols: 80, rows: 24 }).then(
          () => "created",
          (error: unknown) => String(error),
        );
      });
    await window.getByRole("button", { name: "New thread", exact: true }).first().click();
    await expect(window.getByRole("button", { name: "Worktree", exact: true })).toHaveCount(0);
    await window.getByRole("button", { name: "Stay on the local network" }).click();
    await window
      .getByTestId("packages-hint")
      .getByRole("button", { name: "See the packages" })
      .click();
    await expect(window.locator(".view-header__title")).toHaveText("Packages");
    expect(await terminal()).toContain("désactivé");

    const surface = window.getByTestId("settings-surface");
    for (const name of ["Terminal", "Git worktrees", "Browser"]) {
      await surface.getByRole("switch", { name, exact: true }).click();
      await expect(surface.getByRole("switch", { name, exact: true })).toBeChecked();
    }
    expect(await terminal()).toBe("created");
    await window.getByRole("button", { name: "Back to app" }).click();
    await window.getByRole("button", { name: "New thread", exact: true }).first().click();
    await expect(window.getByRole("button", { name: "Worktree", exact: true })).toBeVisible();

    const browserTools = async () => {
      const state = await getDesktopState(window);
      const runtime = state.runtimeByWorkspace[state.selectedWorkspaceId];
      return runtime?.extensions.find((entry) => entry.path.includes("jarvis-browser"))?.enabled;
    };
    await expect.poll(browserTools).toBe(true);
    await openPackages(window);
    await surface.getByRole("switch", { name: "Browser", exact: true }).click();
    await expect.poll(browserTools).toBe(false);
  } finally {
    await harness.close();
  }
});

// Issues #73 and #74: nothing before the user's agreement, and one project at a time if they wish.
test("a package is read, agreed to, turned on in one folder, then removed", async () => {
  test.setTimeout(120_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  await seedAgentDir(agentDir);
  const alpha = await makeWorkspace("packages-alpha");
  const beta = await makeWorkspace("packages-beta");
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [alpha, beta],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Before the package", { workspaceName: basename(alpha) });
    const tools = async (path: string) => {
      const state = await getDesktopState(window);
      const id = state.workspaces.find((workspace) => workspace.path === path)!.id;
      return (state.runtimeByWorkspace[id]?.extensions ?? [])
        .filter((extension) => extension.enabled)
        .flatMap((extension) => extension.tools.map((tool) => tool.name));
    };
    await harness.electronApp.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
    }, MODELE);

    const surface = await openPackages(window);
    await surface.getByRole("button", { name: "Choose a folder" }).click();
    const dialog = window.getByTestId("package-install-dialog");
    await expect(dialog).toContainText("note-de-reunion");
    await expect(dialog).toContainText("No particular access");
    expect(existsSync(join(agentDir, "packages", "jarvis-paquet-modele"))).toBe(false);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(surface.getByTestId("installed-package")).toHaveCount(0);

    await surface.getByRole("button", { name: "Choose a folder" }).click();
    await dialog.getByRole("combobox").selectOption({ label: basename(alpha) });
    await dialog.getByRole("button", { name: "Install" }).click();
    await expect(dialog).toHaveCount(0);
    const row = surface.getByTestId("installed-package");
    await expect(row).toContainText(`On in ${basename(alpha)}`);
    await expect.poll(() => tools(alpha)).toContain("compter_mots");
    expect(await tools(beta)).not.toContain("compter_mots");
    expect(await readFile(join(alpha, ".pi", "settings.json"), "utf8")).toContain("paquet-modele");
    expect(existsSync(join(beta, ".pi", "settings.json"))).toBe(false);

    await row.getByRole("button", { name: "Details" }).click();
    await row.getByRole("switch", { name: "Template package : Every folder" }).click();
    await expect.poll(() => tools(beta)).toContain("compter_mots");
    await row.getByRole("button", { name: "Remove", exact: true }).click();
    await row.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(row).toHaveCount(0);
    await expect.poll(() => tools(alpha)).not.toContain("compter_mots");
    expect(await tools(beta)).not.toContain("compter_mots");
    expect(existsSync(join(agentDir, "packages", "jarvis-paquet-modele"))).toBe(false);
    const sessions = (await getDesktopState(window)).workspaces.flatMap((w) => w.sessions);
    expect(sessions.map((session) => session.title)).toContain("Before the package");
  } finally {
    await harness.close();
  }
});

// Issue #74: the catalogue inside Jarvis installs without any download, views included.
test("a package of the built-in catalogue installs offline and shows its view", async () => {
  test.setTimeout(120_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  await seedAgentDir(agentDir);
  const folder = await makeWorkspace("packages-catalog");
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [folder],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Trace me");
    const surface = await openPackages(window);
    const offered = surface.locator(".settings-row", { hasText: "Reply trace" });
    await offered.getByRole("button", { name: "Install" }).click();
    const dialog = window.getByTestId("package-install-dialog");
    await dialog.getByRole("button", { name: "Install" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(surface.getByTestId("installed-package")).toContainText("On everywhere");
    const state = await getDesktopState(window);
    const extensions = Object.values(state.runtimeByWorkspace).flatMap((r) => r.extensions);
    const trace = extensions.find((extension) => extension.path.includes("/packages/"));
    expect(trace?.diagnostics).toEqual([]);
    await window.getByRole("button", { name: "Back to app" }).click();
    await window.getByTestId("toggle-side-panel").click();
    await window.getByRole("button", { name: "Add tab", exact: true }).click();
    const chooser = window.getByTestId("workbench-chooser");
    await chooser.getByRole("button", { name: "Trace", exact: true }).click();
    const frame = window.frameLocator('[data-testid="extension-view-frame"]');
    await expect(frame.getByRole("heading", { name: "Trace", exact: true })).toBeVisible({
      timeout: 15_000,
    });
  } finally {
    await harness.close();
  }
});
