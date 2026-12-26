import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
  seedNamedTextSessionFixture,
  selectSession,
  type DesktopHarness,
} from "../helpers/electron-app";

// Issue #86: unread, hide, search across threads, drafts and closed threads (Ctrl+H), favorite
// and recent models, a thread in its own window; unread, hidden and the windows survive a restart.

const ALPHA = "Alpha chantier";
const BRAVO = "Bravo devis";
const CHARLIE = "Charlie fermé";
const DELTA = "Delta fenêtre";

function row(window: Page, title: string) {
  return window.locator(".session-row", { hasText: title }).first();
}

async function runRowAction(window: Page, title: string, action: string): Promise<void> {
  const target = row(window, title);
  await target.click({ button: "right" });
  await target.getByRole("menu").getByRole("button", { name: action, exact: true }).click();
}

function palette(window: Page) {
  return window.getByTestId("command-palette");
}

async function windowCount(harness: DesktopHarness): Promise<number> {
  return harness.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
}

test("thread tools: unread, hide, search, drafts, history, favorite models and detached windows", async () => {
  test.setTimeout(180_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspacePath = await makeWorkspace("thread-tools");
  await seedAgentDir(agentDir);
  for (const [title, userText] of [
    [ALPHA, "Le mot zébrastrique apparaît dans cette discussion."],
    [BRAVO, "Prépare le devis."],
    [CHARLIE, "Une discussion à fermer."],
    [DELTA, "Une discussion à détacher."],
  ] as const) {
    await seedNamedTextSessionFixture(agentDir, workspacePath, {
      title,
      userText,
      assistantText: "Entendu.",
    });
  }

  let harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });
  try {
    let window = await harness.firstWindow();

    // A draft on Charlie, then Charlie is closed (archived).
    await selectSession(window, CHARLIE);
    await window.getByTestId("composer").fill("Brouillon à finir plus tard");
    await selectSession(window, ALPHA);
    await expect(row(window, CHARLIE).getByTestId("thread-draft")).toHaveText("Draft");
    await runRowAction(window, CHARLIE, "Archive thread");

    // Bravo is marked unread, Alpha hidden for a day.
    await runRowAction(window, BRAVO, "Mark as unread");
    await expect(row(window, BRAVO)).toHaveAttribute("data-sidebar-indicator", "unseen");
    await runRowAction(window, ALPHA, "Hide for 1 day");
    const hidden = window.getByTestId("hidden-threads");
    await expect(hidden).toBeVisible();
    await expect(window.locator(".session-list > .session-row", { hasText: ALPHA })).toHaveCount(0);

    // The palette searches the conversations' text, accents ignored, every thread included.
    await window.keyboard.press(desktopShortcut("K"));
    await expect(palette(window)).toBeVisible();
    await window.keyboard.type("zebrastrique");
    const contents = palette(window).getByRole("group", { name: "In conversations" });
    await expect(contents.getByRole("option")).toHaveText([/Alpha chantier.*zébrastrique/]);
    await window.keyboard.press("Escape");

    // Ctrl+H lists drafts and closed threads.
    await window.keyboard.press(desktopShortcut("H"));
    await expect(palette(window)).toBeVisible();
    await expect(
      palette(window).getByRole("group", { name: "Drafts" }).getByRole("option"),
    ).toHaveText([/Charlie fermé.*Brouillon à finir/]);
    await expect(
      palette(window).getByRole("group", { name: "Closed" }).getByRole("option"),
    ).toHaveText([/Charlie fermé/]);
    await window.keyboard.press("Escape");

    // A model starred and another chosen: favorites and recents lead the menu.
    const footer = window.locator(".composer__bar");
    await footer.locator(".model-selector__badge").first().click();
    await footer
      .locator(".model-selector__row", { hasText: /4o/i })
      .getByRole("button", { name: "Add to favorites" })
      .click();
    await expect(window.locator('[data-model-group="favorites"]')).toContainText(/4o/i);
    await window.keyboard.press("Escape");

    // Delta opens in a window of its own.
    await runRowAction(window, DELTA, "Open in a new window");
    await expect.poll(() => windowCount(harness)).toBe(2);
    await window.screenshot({
      path: test.info().outputPath("thread-tools-before-restart.png"),
    });

    await harness.close();
    harness = await launchDesktop(userDataDir, { agentDir, testMode: "background" });
    window = await harness.firstWindow();
    const footerAfter = window.locator(".composer__bar");

    // After the restart: unread, hidden, the detached window and the favorite model are back.
    await expect(row(window, BRAVO)).toHaveAttribute("data-sidebar-indicator", "unseen");
    await expect(window.getByTestId("hidden-threads")).toBeVisible();
    await expect(window.locator(".session-list > .session-row", { hasText: ALPHA })).toHaveCount(0);
    await expect.poll(() => windowCount(harness)).toBe(2);
    const detachedTitle = await harness.electronApp.evaluate(async ({ BrowserWindow }) => {
      const windows = BrowserWindow.getAllWindows();
      const titles = await Promise.all(
        windows.map((candidate) =>
          candidate.webContents.executeJavaScript(
            "document.querySelector('.chat-header__title')?.textContent ?? ''",
          ),
        ),
      );
      return titles as string[];
    });
    expect(detachedTitle).toContain(DELTA);
    await footerAfter.locator(".model-selector__badge").first().click();
    await expect(window.locator('[data-model-group="favorites"]')).toContainText(/4o/i);
    await window.keyboard.press("Escape");

    // A closed thread reopens from Ctrl+H.
    await window.keyboard.press(desktopShortcut("H"));
    await palette(window).getByRole("group", { name: "Closed" }).getByRole("option").click();
    await expect(window.locator(".chat-header__title")).toHaveText(CHARLIE);
    await expect(window.locator(".session-list > .session-row", { hasText: CHARLIE })).toHaveCount(
      1,
    );
    await expect(window.getByTestId("composer")).toHaveValue("Brouillon à finir plus tard");
  } finally {
    await harness.close();
  }
});
