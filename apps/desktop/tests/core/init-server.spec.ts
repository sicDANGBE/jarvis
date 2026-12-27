import { generateKeyPairSync, sign } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import {
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
} from "../helpers/electron-app";

// Issue #100: the agency's initialization server (contract of docs/api-initialisation.md).

function keyPair() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const seal = (bundle: Record<string, unknown>, keyId?: string) => {
    const payload = Buffer.from(JSON.stringify(bundle));
    return {
      payload: payload.toString("base64"),
      signature: sign(null, payload, privateKey).toString("base64"),
      ...(keyId ? { keyId } : {}),
    };
  };
  return { pem, seal };
}

type Answer = (headers: IncomingHttpHeaders) => { status: number; body?: string };

async function startInitServer(answer: { current: Answer }) {
  const requests: IncomingHttpHeaders[] = [];
  const server: Server = createServer((request, response) => {
    if (request.url !== "/v1/jarvis/init") {
      response.writeHead(404).end();
      return;
    }
    requests.push(request.headers);
    const { status, body } = answer.current(request.headers);
    response.writeHead(status, { "content-type": "application/json" }).end(body ?? "");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/jarvis/init`;
  return {
    url,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const ISSUED = new Date(Date.now() - 3600_000).toISOString();
const EXPIRES = new Date(Date.now() + 14 * 24 * 3600_000).toISOString();

function agencyBundle(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    issuedAt: ISSUED,
    expiresAt: EXPIRES,
    systemPrompt: "Assistant de l'agence.",
    egress: { mode: "intranet", hosts: [] },
    settings: { "network.internet": { value: false, locked: true } },
    ...overrides,
  };
}

async function openApplicationSettings(window: import("@playwright/test").Page) {
  await window.keyboard.press(desktopShortcut(","));
  const surface = window.getByTestId("settings-surface");
  await surface.getByRole("button", { name: "Application", exact: true }).click();
  return surface;
}

/** The page reads the state when it opens: reopen it until the server's answer shows. */
async function expectServerState(surface: import("@playwright/test").Locator, text: string) {
  await expect(async () => {
    await surface.getByRole("button", { name: "Network", exact: true }).click();
    await surface.getByRole("button", { name: "Application", exact: true }).click();
    await expect(surface).toContainText(text, { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
}

test("receives the signed configuration, applies it at once, then asks with If-None-Match", async () => {
  test.setTimeout(120_000);
  const retired = keyPair();
  const current = keyPair();
  const answer = {
    current: ((): ReturnType<Answer> => ({
      status: 200,
      body: JSON.stringify(current.seal(agencyBundle(), "2027")),
    })) as Answer,
  };
  const server = await startInitServer(answer);
  const userDataDir = await makeUserDataDir();
  // With a server, the rest of the local file is not used.
  await writeFile(
    join(userDataDir, "jarvis-config.json"),
    JSON.stringify({
      server: {
        url: server.url,
        publicKeys: [
          { keyId: "2026", pem: retired.pem },
          { keyId: "2027", pem: current.pem },
        ],
      },
      settings: { "traces.internet.upload": { value: true, locked: true } },
    }),
  );
  const workspace = await makeWorkspace("init-server");
  try {
    let harness = await launchDesktop(userDataDir, {
      initialWorkspaces: [workspace],
      testMode: "background",
    });
    try {
      const window = await harness.firstWindow();
      const surface = await openApplicationSettings(window);
      // Signed by the second key of the rotation, and applied without a restart.
      await expectServerState(surface, "Configuration received from the agency's server");
      await expect(surface).toContainText(server.url);
      await expect(surface.getByRole("button", { name: "Restart Jarvis" })).toHaveCount(0);
      await surface.getByRole("button", { name: "Network", exact: true }).click();
      await expect(
        surface.getByRole("switch", { name: "Internet access", exact: true }),
      ).toBeDisabled();

      // Nothing about this computer in the request.
      const version = await harness.electronApp.evaluate(({ app }) => app.getVersion());
      const sent = JSON.stringify(server.requests[0]);
      for (const forbidden of [version, "Electron", "Chrome", "Linux", "X11", "x86_64"]) {
        expect(sent).not.toContain(forbidden);
      }
      expect(server.requests[0]?.["if-none-match"]).toBeUndefined();
      expect(server.requests[0]?.authorization).toBeUndefined();
    } finally {
      await harness.close();
    }

    // Next start: the cached configuration applies at once; the server answers 304.
    answer.current = (headers) =>
      headers["if-none-match"] === `"${ISSUED}"` ? { status: 304 } : { status: 500 };
    harness = await launchDesktop(userDataDir, {
      initialWorkspaces: [workspace],
      testMode: "background",
    });
    try {
      const window = await harness.firstWindow();
      const surface = await openApplicationSettings(window);
      await expectServerState(surface, "last answer");
      await expect(surface).toContainText("Configuration received from the agency's server");
      expect(server.requests.at(-1)?.["if-none-match"]).toBe(`"${ISSUED}"`);
      await surface.getByRole("button", { name: "Network", exact: true }).click();
      await expect(
        surface.getByRole("switch", { name: "Internet access", exact: true }),
      ).toBeDisabled();
    } finally {
      await harness.close();
    }
    expect(await readFile(join(userDataDir, "init-config.json"), "utf8")).toContain("2027");
  } finally {
    await server.close();
  }
});

test("a refusal locks Jarvis; without a valid configuration, intranet only", async () => {
  test.setTimeout(120_000);
  const { pem } = keyPair();
  const answer = {
    current: ((): ReturnType<Answer> => ({
      status: 403,
      body: "Compte désactivé : voyez le support.",
    })) as Answer,
  };
  const server = await startInitServer(answer);
  const userDataDir = await makeUserDataDir();
  await writeFile(
    join(userDataDir, "jarvis-config.json"),
    JSON.stringify({ server: { url: server.url, publicKeys: [{ pem }] } }),
  );
  // The user had opened Internet: the restricted mode must close it.
  await writeFile(
    join(userDataDir, "jarvis-settings.json"),
    JSON.stringify({ "network.internet": true }),
  );
  const workspace = await makeWorkspace("init-server-refused");
  try {
    let harness = await launchDesktop(userDataDir, {
      initialWorkspaces: [workspace],
      testMode: "background",
    });
    try {
      const window = await harness.firstWindow();
      const lock = window.getByTestId("sign-in-screen");
      await expect(lock).toBeVisible();
      await expect(lock).toContainText("Compte désactivé : voyez le support.");
      await expect(lock.getByRole("button", { name: /Sign in with/ })).toHaveCount(0);
    } finally {
      await harness.close();
    }

    // Server down: the refusal stays until the server answers favourably.
    answer.current = () => ({ status: 503 });
    harness = await launchDesktop(userDataDir, {
      initialWorkspaces: [workspace],
      testMode: "background",
    });
    try {
      const window = await harness.firstWindow();
      await expect(window.getByTestId("sign-in-screen")).toBeVisible();
    } finally {
      await harness.close();
    }

    // Without the refusal (cleared here by hand), a server that is down leaves no valid
    // configuration: restricted, and the user is told.
    await rm(join(userDataDir, "init-denied.json"));
    harness = await launchDesktop(userDataDir, {
      initialWorkspaces: [workspace],
      testMode: "background",
    });
    try {
      const window = await harness.firstWindow();
      const notice = window
        .getByTestId("network-notice")
        .filter({ hasText: "No valid configuration from the agency's server" });
      await expect(notice).toBeVisible({ timeout: 20_000 });
      const outcome = await harness.electronApp.evaluate(async () => {
        try {
          await fetch("http://8.8.8.8/");
          return "connecté";
        } catch (error) {
          return (error as { cause?: { code?: string } }).cause?.code ?? String(error);
        }
      });
      expect(outcome).toBe("EJARVISNETWORK");
      const surface = await openApplicationSettings(window);
      await expectServerState(surface, "HTTP 503");
      await expect(surface).toContainText(
        "No valid configuration from the agency's server: intranet only",
      );
    } finally {
      await harness.close();
    }
  } finally {
    await server.close();
  }
});
