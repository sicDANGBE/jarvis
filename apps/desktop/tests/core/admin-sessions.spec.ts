import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  createNamedThread,
  desktopShortcut,
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  type PiAppWindow,
} from "../helpers/electron-app";

async function launch(role: "admin" | "user") {
  const userDataDir = await makeUserDataDir();
  const workspace = await makeWorkspace(`admin-${role}`);
  await mkdir(join(workspace, ".agents", "skills", "demo-skill"), { recursive: true });
  await writeFile(
    join(workspace, ".agents", "skills", "demo-skill", "SKILL.md"),
    "# Demo Skill\n\nUse this skill for a short demo.\n",
  );
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspace],
    testMode: "background",
    envOverrides: {
      JARVIS_APPROVAL_DEFAULT_MODE: "ask",
      ...(role === "user" ? { JARVIS_TEST_USER_ROLE: "user" } : {}),
    },
  });
  const window = await harness.firstWindow();
  await createNamedThread(window, "Admin thread");
  return { harness, window };
}

async function settingsNav(window: Page, admin: boolean): Promise<string> {
  await window.keyboard.press(desktopShortcut(","));
  // The role arrives with the sign-in state; an administrator's pages appear once it is known.
  if (admin) {
    await expect(window.getByTestId("settings-surface").locator("nav")).toContainText("Providers");
  }
  const text = await window.getByTestId("settings-surface").locator("nav").innerText();
  await window.getByRole("button", { name: "Back to app" }).click();
  return text;
}

async function approvalModes(window: Page): Promise<string> {
  await window.getByTestId("approval-mode").click();
  const text = await window.locator(".approval-mode__menu").innerText();
  await window.keyboard.press("Escape");
  return text;
}

async function skillToggles(window: Page): Promise<number> {
  await window.getByRole("button", { name: "Skills", exact: true }).click();
  await expect(window.getByTestId("skills-list")).toContainText("Demo Skill");
  // Without the right, the switch shows the skill's state but cannot be changed.
  const count = await window
    .getByTestId("skills-list")
    .locator('[role="switch"]:not([disabled])')
    .count();
  await window.getByRole("button", { name: "Back to app" }).click();
  return count;
}

// Issue #32: providers, MCP servers, extensions and skills, full access and the audit log are for
// administrators; an ordinary user does not see them, and the main process refuses them.
test("an ordinary user does not see the administrators' options", async () => {
  test.setTimeout(120_000);
  const { harness, window } = await launch("user");
  try {
    const nav = await settingsNav(window, false);
    expect(nav).toContain("Application");
    expect(nav).toContain("Models");
    for (const reserved of ["Providers", "MCP servers", "Activity"]) {
      expect(nav).not.toContain(reserved);
    }
    const modes = await approvalModes(window);
    expect(modes).toContain("Ask");
    expect(modes).not.toContain("Full access");
    expect(await skillToggles(window)).toBe(0);

    // The main process refuses them even when asked directly.
    const state = await getDesktopState(window);
    const workspaceId = state.workspaces[0]!.id;
    const sessionId = state.selectedSessionId!;
    const refusals = await window.evaluate(
      async ({ workspaceId, sessionId }) => {
        const api = (window as PiAppWindow).piApp!;
        const attempts: Record<string, () => Promise<unknown>> = {
          fullAccess: () => api.setApprovalMode({ workspaceId, sessionId }, "full"),
          audit: () => api.queryAudit({}),
          mcp: () => api.addMcpServer(workspaceId, { name: "x", command: "node", args: [] }),
          provider: () => api.setProviderApiKey(workspaceId, "openai", "sk-x"),
        };
        const results: Record<string, string> = {};
        for (const [name, attempt] of Object.entries(attempts)) {
          results[name] = await attempt().then(
            () => "allowed",
            (error: unknown) => String(error),
          );
        }
        return results;
      },
      { workspaceId, sessionId },
    );
    for (const result of Object.values(refusals)) {
      expect(result).toContain("Réservé aux administrateurs");
    }
  } finally {
    await harness.close();
  }
});

test("an administrator sees and uses them", async () => {
  test.setTimeout(120_000);
  const { harness, window } = await launch("admin");
  try {
    const nav = await settingsNav(window, true);
    for (const reserved of ["Providers", "MCP servers", "Activity"]) {
      expect(nav).toContain(reserved);
    }
    expect(await approvalModes(window)).toContain("Full access");
    expect(await skillToggles(window)).toBeGreaterThan(0);
  } finally {
    await harness.close();
  }
});
