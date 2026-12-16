import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
} from "../helpers/electron-app";

const GATEWAY = "passerelle";

/** A gateway that announces far more models than anyone wants to read. */
async function seedGateway(agentDir: string, count: number, enabledModels?: readonly string[]) {
  await mkdir(agentDir, { recursive: true });
  await writeFile(
    join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        [GATEWAY]: {
          baseUrl: "http://127.0.0.1:9/v1",
          api: "openai-completions",
          apiKey: "test",
          models: Array.from({ length: count }, (_, index) => ({
            id: `famille-${index % 7}/modele-${String(index).padStart(4, "0")}`,
          })),
        },
      },
    }),
  );
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({
      defaultProvider: GATEWAY,
      defaultModel: "famille-0/modele-0000",
      ...(enabledModels ? { enabledModels } : {}),
    }),
  );
}

async function launch(count: number, enabledModels?: readonly string[]) {
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  await seedGateway(agentDir, count, enabledModels);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("local-mode")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  return { harness, window: await harness.firstWindow(), agentDir, userDataDir };
}

async function openModels(window: Page) {
  await window.keyboard.press(desktopShortcut(","));
  await window.getByRole("button", { name: "Models", exact: true }).click();
  return window.getByTestId("settings-model-list");
}

// Issue #65: only configured providers, and only the models the user chose.
test("a gateway with 2,000 models stays readable, and the user picks the models shown", async () => {
  test.setTimeout(90_000);
  const { harness, window, agentDir } = await launch(2000);
  try {
    await window.getByRole("button", { name: "New thread", exact: true }).first().click();
    await window.locator(".new-thread__hint .model-selector__badge").first().click();
    const dropdown = window.locator(".new-thread__hint .model-selector__dropdown").first();
    await expect(dropdown.locator(".model-selector__item")).toHaveCount(40);
    await expect(dropdown).toContainText("1960 more models");
    await dropdown.getByRole("textbox").fill("modele-1234");
    await expect(dropdown.locator(".model-selector__item")).toHaveCount(1);
    await window.keyboard.press("Escape");

    const list = await openModels(window);
    await expect(list.locator(".provider-card")).toHaveCount(1);
    await expect(list).toContainText("All shown (2000)");
    await expect(list.locator(".model-row")).toHaveCount(0);
    await list.getByRole("button", { name: "Choose the models shown" }).click();
    await expect(list).toContainText("1 shown of 2000");
    await list.getByRole("searchbox").fill("modele-1234");
    await list
      .getByRole("switch", { name: `Enable ${GATEWAY}/famille-2/modele-1234`, exact: true })
      .click();
    await expect(list).toContainText("2 shown of 2000");
    const settings = JSON.parse(await readFile(join(agentDir, "settings.json"), "utf8")) as {
      enabledModels?: unknown;
    };
    expect(settings.enabledModels).toEqual([
      `${GATEWAY}/famille-0/modele-0000`,
      `${GATEWAY}/famille-2/modele-1234`,
    ]);

    await window.getByRole("button", { name: "Back to app" }).click();
    await window.getByRole("button", { name: "New thread", exact: true }).first().click();
    await window.locator(".new-thread__hint .model-selector__badge").first().click();
    await expect(dropdown.locator(".model-selector__item")).toHaveCount(2);
  } finally {
    await harness.close();
  }
});

// Issue #64: patterns left over from a removed provider must not block the composer.
test("leftover model choices do not turn every model off", async () => {
  test.setTimeout(60_000);
  const { harness, window } = await launch(3, ["ancien-fournisseur/modele"]);
  try {
    await window.getByRole("button", { name: "New thread", exact: true }).first().click();
    await window.getByTestId("new-thread-composer").fill("bonjour");
    await expect(window.getByTestId("model-onboarding-notice")).toHaveCount(0);
    await expect(window.getByRole("button", { name: "Start thread" })).toBeEnabled();
    const list = await openModels(window);
    await expect(window.locator(".settings-view")).toContainText("no longer exist");
    await expect(list.getByRole("switch")).toHaveCount(3);
  } finally {
    await harness.close();
  }
});

// Issue #63: the local network by default, and the user opens the rest knowingly.
test("the first launch offers the Internet, and a blocked site can be allowed", async () => {
  test.setTimeout(60_000);
  const { harness, window, userDataDir } = await launch(1);
  const reach = () =>
    harness.electronApp.evaluate(() =>
      fetch("http://8.8.8.8/", { signal: AbortSignal.timeout(1500) }).then(
        () => "reached",
        (error: unknown) =>
          (error as { cause?: { code?: string } }).cause?.code === "EJARVISNETWORK"
            ? "blocked"
            : "tried",
      ),
    );
  const userSettings = async () =>
    JSON.parse(await readFile(join(userDataDir, "jarvis-settings.json"), "utf8")) as unknown;
  try {
    await window.getByRole("button", { name: "New thread", exact: true }).first().click();
    const choice = window.getByTestId("network-choice");
    await expect(choice).toBeVisible();
    expect(await reach()).toBe("blocked");
    await choice.getByRole("button", { name: "Stay on the local network" }).click();
    await expect(choice).toHaveCount(0);
    expect(await userSettings()).toEqual({ "network.internet": false });

    await window
      .getByTestId("network-notice")
      .filter({ hasText: "8.8.8.8" })
      .getByRole("button", { name: "Allow 8.8.8.8" })
      .click();
    await expect.poll(userSettings).toEqual({
      "network.internet": false,
      "network.hosts": ["8.8.8.8"],
    });
    expect(await reach()).not.toBe("blocked");

    await window.keyboard.press(desktopShortcut(","));
    await window.getByRole("button", { name: "Network", exact: true }).click();
    await window.getByRole("button", { name: "Remove 8.8.8.8" }).click();
    await expect.poll(reach).toBe("blocked");
  } finally {
    await harness.close();
  }
});

// Chromium has its own traffic outside webRequest (spellcheck dictionaries, for one): a proxy sees it.
test("starting Jarvis contacts nothing outside the computer", async () => {
  test.setTimeout(60_000);
  const seen: string[] = [];
  const proxy = createServer((request, response) => {
    seen.push(String(request.url));
    response.writeHead(403).end();
  });
  proxy.on("connect", (request, socket) => {
    seen.push(String(request.url));
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
  });
  await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(proxy.address() as { port: number }).port}`;
  const harness = await launchDesktop(await makeUserDataDir(), {
    initialWorkspaces: [await makeWorkspace("offline-start")],
    testMode: "background",
    envOverrides: {
      HTTPS_PROXY: url,
      HTTP_PROXY: url,
      https_proxy: url,
      http_proxy: url,
      NO_PROXY: "",
      no_proxy: "",
    },
  });
  try {
    const window = await harness.firstWindow();
    await window.waitForTimeout(8_000);
    expect(seen).toEqual([]);
  } finally {
    await harness.close();
    proxy.close();
  }
});
