import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, expect, test, type Page } from "@playwright/test";
import {
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  type DesktopHarness,
} from "../helpers/electron-app";

const ISSUER = "http://127.0.0.1:8180/realms/agence";

/** Signs in on the Keycloak page Jarvis would have opened in the system browser. */
async function completeSignIn(harness: DesktopHarness, username: string): Promise<void> {
  let url: string | undefined;
  await expect
    .poll(async () => {
      url = await harness.electronApp.evaluate(
        () => (globalThis as { __jarvisAuthUrl?: string }).__jarvisAuthUrl,
      );
      return url;
    })
    .toBeTruthy();
  const executablePath = process.env.JARVIS_TEST_CHROMIUM;
  const browser = await chromium
    .launch(executablePath ? { executablePath } : {})
    .catch((error: unknown) => {
      test.skip(true, `Chromium indisponible (JARVIS_TEST_CHROMIUM) : ${String(error)}`);
      throw error;
    });
  try {
    const page = await browser.newPage();
    await page.goto(url as string);
    await page.fill("#username", username);
    await page.fill("#password", username);
    await page.click("#kc-login");
    await page.waitForURL(/127\.0\.0\.1:\d+\/callback/);
  } finally {
    await browser.close();
  }
}

async function launch(userDataDir: string, workspace: string): Promise<DesktopHarness> {
  return launchDesktop(userDataDir, {
    initialWorkspaces: [workspace],
    testMode: "background",
    envOverrides: { JARVIS_OIDC_TEST_CAPTURE: "1", JARVIS_VAULT_TEST_CIPHER: "1" },
  });
}

async function accountName(window: Page) {
  return window.getByTestId("sidebar-account-name");
}

// Issue #16: with identity providers configured, Jarvis stays locked until the user signs in
// through the provider (here the development Keycloak), keeps the session across restarts and
// signs out from Settings.
test("signs in with Keycloak, keeps the session and signs out", async () => {
  test.setTimeout(180_000);
  const up = await fetch(`${ISSUER}/.well-known/openid-configuration`).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, "Keycloak de développement non lancé (scripts/dev-keycloak.sh)");

  const userDataDir = await makeUserDataDir();
  const workspace = await makeWorkspace("oidc");
  await writeFile(
    join(userDataDir, "jarvis-config.json"),
    JSON.stringify({
      auth: {
        providers: [
          { id: "agence", label: "Agence", issuer: ISSUER, clientId: "jarvis-desktop" },
          { id: "partenaire", label: "Partenaire", issuer: ISSUER, clientId: "jarvis-desktop" },
        ],
      },
    }),
  );

  let harness = await launch(userDataDir, workspace);
  try {
    const window = await harness.firstWindow();
    const screen = window.getByTestId("sign-in-screen");
    await expect(screen).toBeVisible();
    // Every configured provider is offered.
    await expect(screen.getByRole("button", { name: "Sign in with Partenaire" })).toBeVisible();
    await screen.getByRole("button", { name: "Sign in with Agence" }).click();
    await expect(screen).toContainText("Finish signing in in your browser");
    await completeSignIn(harness, "alice");
    await expect(screen).toBeHidden();
    await expect(await accountName(window)).toHaveText("Alice Admin");
    await expect(window.getByTestId("sidebar-account-plan")).toBeVisible();
  } finally {
    await harness.close();
  }

  // The session reopens on the next launch without the browser.
  harness = await launch(userDataDir, workspace);
  try {
    const window = await harness.firstWindow();
    await expect(await accountName(window)).toHaveText("Alice Admin");
    await expect(window.getByTestId("sign-in-screen")).toHaveCount(0);

    await window.keyboard.press(desktopShortcut(","));
    const surface = window.getByTestId("settings-surface");
    await surface.getByRole("button", { name: "Application", exact: true }).click();
    await expect(surface).toContainText("Signed in as Alice Admin with Agence");
    await expect(surface).toContainText("jarvis-admin");
    await surface.getByRole("button", { name: "Sign out" }).click();
    await expect(window.getByTestId("sign-in-screen")).toBeVisible();
  } finally {
    await harness.close();
  }
});
