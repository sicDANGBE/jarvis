import { basename } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  chooseThreadGrouping,
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
} from "../helpers/electron-app";

async function folderMenu(window: Page, name: string) {
  await window.getByRole("button", { name: `Workspace actions for ${name}` }).click();
}

// Issues #19 and #20: a project groups folders, the sidebar can sort threads by project, and
// projects survive a restart; deleting one keeps its folders and threads.
test("groups folders into projects and sorts the sidebar by project", async () => {
  test.setTimeout(120_000);
  const userDataDir = await makeUserDataDir();
  const site = await makeWorkspace("site-web");
  const api = await makeWorkspace("api-interne");
  const notes = await makeWorkspace("notes");
  const launch = () =>
    launchDesktop(userDataDir, { initialWorkspaces: [site, api, notes], testMode: "background" });

  let harness = await launch();
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Site thread", { workspaceName: basename(site) });
    // Without projects, every folder sits under "Without project".
    await chooseThreadGrouping(window, "project");

    // A new project from a folder's menu, then a second folder attached to it.
    await folderMenu(window, basename(site));
    await window.getByRole("button", { name: "New project with this folder…" }).click();
    const dialog = window.getByTestId("project-dialog");
    await dialog.getByRole("textbox", { name: "Project name" }).fill("Refonte agence");
    await dialog.getByRole("button", { name: "Save" }).click();
    await folderMenu(window, basename(api));
    await window.getByRole("button", { name: "Add to “Refonte agence”" }).click();

    const project = window.getByRole("region", { name: "Refonte agence" });
    await expect(project).toContainText(basename(site));
    await expect(project).toContainText(basename(api));
    await expect(project).toContainText("Site thread");
    const without = window.getByRole("region", { name: "Without project" });
    await expect(without).toContainText(basename(notes));
    await expect(without).not.toContainText(basename(site));

    // Rename.
    await project
      .getByRole("button", { name: "Rename the project Refonte agence" })
      .click({ force: true });
    await dialog.getByRole("textbox", { name: "Project name" }).fill("Site de l'agence");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(window.getByRole("region", { name: "Site de l'agence" })).toBeVisible();
  } finally {
    await harness.close();
  }

  // Projects and the grouping survive a restart; deleting keeps folders and threads.
  harness = await launch();
  try {
    const window = await harness.firstWindow();
    const project = window.getByRole("region", { name: "Site de l'agence" });
    await expect(project).toContainText(basename(api));
    window.once("dialog", (dialog) => {
      dialog.accept().catch(() => undefined);
    });
    await project
      .getByRole("button", { name: "Delete the project Site de l'agence" })
      .click({ force: true });
    await expect(window.getByRole("region", { name: "Site de l'agence" })).toHaveCount(0);
    const without = window.getByRole("region", { name: "Without project" });
    await expect(without).toContainText(basename(site));
    await expect(without).toContainText("Site thread");
  } finally {
    await harness.close();
  }
});
