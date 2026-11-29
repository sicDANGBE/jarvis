import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  desktopShortcut,
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
} from "../helpers/electron-app";

// Issue #4: without developer mode, Jarvis shows neither the terminal, the git review, worktrees
// nor extensions, and the main process refuses them too.
test("without developer mode, developer tools are hidden and refused", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir();
  await writeFile(
    join(userDataDir, "jarvis-config.json"),
    JSON.stringify({ features: { developerMode: false } }),
  );
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [await makeWorkspace("no-dev-mode")],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await expect(window.getByRole("button", { name: "Extensions", exact: true })).toHaveCount(0);
    await createNamedThread(window, "Plain thread");

    // The terminal shortcut does nothing; the side panel offers the Files tool only.
    await window.keyboard.press(desktopShortcut("j"));
    await expect(window.getByTestId("workbench-chooser")).toHaveCount(0);
    await expect(window.locator(".terminal-panel")).toHaveCount(0);

    // The main process refuses a terminal even if asked directly.
    const state = await getDesktopState(window);
    const refused = await window.evaluate(async (workspaceId) => {
      try {
        await globalThis.window.piApp?.createTerminalSession?.(workspaceId ?? "", "scope", {
          cols: 80,
          rows: 24,
        });
        return "created";
      } catch (error) {
        return String(error);
      }
    }, state.selectedWorkspaceId);
    expect(refused).toContain("mode développeur");

    // No worktree choice for a new thread.
    await window.keyboard.press(desktopShortcut("n"));
    await expect(window.getByRole("button", { name: "Worktree", exact: true })).toHaveCount(0);
  } finally {
    await harness.close();
  }
});
