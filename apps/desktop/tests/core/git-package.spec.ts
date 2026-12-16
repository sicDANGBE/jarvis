import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";

// Issue #76: stage, commit and push from the panel, with an agreement before anything is sent.
test("the Git package commits, then pushes only once the destination is confirmed", async () => {
  test.setTimeout(120_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  await seedAgentDir(agentDir);
  const folder = await makeWorkspace("git-package");
  const remote = join(userDataDir, "remote.git");
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git(folder, "init", "--bare", "--initial-branch=main", remote);
  git(folder, "init", "--initial-branch=main");
  git(folder, "config", "user.name", "Test");
  git(folder, "config", "user.email", "test@example.com");
  git(folder, "config", "commit.gpgsign", "false");
  git(folder, "remote", "add", "origin", remote);
  git(folder, "add", "--all");
  git(folder, "commit", "--allow-empty", "-m", "Premier commit");
  await writeFile(join(folder, "notes.txt"), "bonjour\n");

  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [folder],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Git work");
    await window.keyboard.press(desktopShortcut(","));
    await window.getByRole("button", { name: "Packages", exact: true }).click();
    const surface = window.getByTestId("settings-surface");
    await surface
      .locator(".settings-row", { hasText: "Stage, commit, pull" })
      .getByRole("button", { name: "Install" })
      .click();
    const dialog = window.getByTestId("package-install-dialog");
    await dialog.getByRole("button", { name: "Install" }).click();
    await expect(dialog).toHaveCount(0);
    await window.getByRole("button", { name: "Back to app" }).click();
    await window.getByTestId("toggle-side-panel").click();
    await window.getByRole("button", { name: "Add tab", exact: true }).click();
    await window
      .getByTestId("workbench-chooser")
      .getByRole("button", { name: "Git", exact: true })
      .click();

    const view = window.frameLocator('[data-testid="extension-view-frame"]');
    const commit = view.getByRole("button", { name: "Valider", exact: true });
    await view.getByLabel("Indexer notes.txt").click({ timeout: 15_000 });
    await expect(view.getByText("Modifications · 1 sur 1 à valider")).toBeVisible();
    await expect(commit).toBeDisabled();
    await view.getByLabel("Message du commit").fill("Ajouter les notes");
    await commit.click();
    await expect(view.getByRole("status")).toHaveText("Commit créé.");
    await expect(view.getByLabel("Message du commit")).toHaveValue("");
    expect(git(folder, "log", "-1", "--format=%s")).toBe("Ajouter les notes");

    await view.getByRole("button", { name: "Envoyer", exact: true }).click();
    await expect(view.getByRole("group", { name: "Confirmer l'envoi" })).toContainText(
      "« main » vers origin (dossier local)",
    );
    expect(git(remote, "branch", "--list")).toBe("");
    if (process.env.JARVIS_SHOT) await window.screenshot({ path: process.env.JARVIS_SHOT });
    await view.getByRole("button", { name: "Confirmer l'envoi" }).click();
    await expect(view.getByRole("status")).toHaveText("Branche envoyée.");
    expect(git(remote, "log", "-1", "--format=%s", "main")).toBe("Ajouter les notes");
  } finally {
    await harness.close();
  }
});
