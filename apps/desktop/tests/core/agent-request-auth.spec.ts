import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";

const ISSUER = "http://127.0.0.1:8180/realms/agence";

// Issue #18: the agent's calls to an agency destination carry the signed-in user's token and the
// configured headers.
test("the agent's calls to the agency carry the user's token and headers", async () => {
  test.setTimeout(180_000);
  const up = await fetch(`${ISSUER}/.well-known/openid-configuration`).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, "Keycloak de développement non lancé (scripts/dev-keycloak.sh)");

  const server = await startScriptedOpenAiServer(() => ({ text: "Réponse authentifiée" }));
  const port = new URL(server.baseUrl).port;
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  await seedAgentDir(agentDir, {
    withOpenAiAuth: false,
    withDefaultModel: false,
    enabledModels: ["scripted-test/scripted"],
  });
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({
      defaultProvider: "scripted-test",
      defaultModel: "scripted",
      enabledModels: ["scripted-test/scripted"],
    }),
  );
  await writeFile(
    join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        "scripted-test": {
          baseUrl: server.baseUrl,
          api: "openai-completions",
          apiKey: "$UNUSED_KEY",
          models: [{ id: "scripted" }],
        },
      },
    }),
  );
  await writeFile(
    join(userDataDir, "jarvis-config.json"),
    JSON.stringify({
      auth: {
        providers: [{ id: "agence", label: "Agence", issuer: ISSUER, clientId: "jarvis-desktop" }],
        destinations: [
          {
            hosts: [`127.0.0.1:${port}`],
            bearer: true,
            headers: { "X-Agence-Utilisateur": "{username}" },
          },
        ],
      },
    }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("request-auth")],
    scrubProviderEnv: true,
    testMode: "background",
    envOverrides: {
      JARVIS_OIDC_TEST_CAPTURE: "1",
      JARVIS_VAULT_TEST_CIPHER: "1",
      UNUSED_KEY: "cle-statique",
    },
  });
  try {
    const window = await harness.firstWindow();
    await window.getByRole("button", { name: "Sign in with Agence" }).click();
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
      await page.fill("#username", "alice");
      await page.fill("#password", "alice");
      await page.click("#kc-login");
      await page.waitForURL(/127\.0\.0\.1:\d+\/callback/);
    } finally {
      await browser.close();
    }
    await expect(window.getByTestId("sign-in-screen")).toHaveCount(0);

    await createNamedThread(window, "Auth thread");
    await window.getByTestId("composer").fill("Bonjour");
    await window.getByTestId("composer").press("Enter");
    await expect(window.getByTestId("transcript")).toContainText("Réponse authentifiée");

    const chat = server.requests.find((request) => request.messages.some((m) => m.role === "user"));
    expect(chat?.headers["x-agence-utilisateur"]).toBe("alice");
    const bearer = chat?.authorization ?? "";
    expect(bearer).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    const claims = JSON.parse(
      Buffer.from(bearer.split(" ")[1]?.split(".")[1] ?? "", "base64url").toString(),
    ) as { preferred_username?: string; iss?: string };
    expect(claims).toMatchObject({ preferred_username: "alice", iss: ISSUER });
  } finally {
    await harness.close();
    await server.close();
  }
});
