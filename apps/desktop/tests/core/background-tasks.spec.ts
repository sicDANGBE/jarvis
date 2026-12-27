import { execFileSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  desktopShortcut,
  getDesktopState,
  launchDesktop,
  makeWorkspace,
  seedAgentDir,
  spawnDesktopProcess,
  type LaunchDesktopOptions,
} from "../helpers/electron-app";
import {
  startScriptedOpenAiServer,
  type ScriptedChatRequest,
} from "../helpers/scripted-openai-server";

const lastUser = (request: ScriptedChatRequest) =>
  [...request.messages].reverse().find((message) => message.role === "user")?.content ?? "";

function exited(child: ChildProcess, timeoutMs: number): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`still running after ${timeoutMs} ms`));
    }, timeoutMs);
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
}

/** Files changed since the marker, outside the given folders, in the usual system places. */
function writtenOutside(marker: string, allowed: readonly string[]): string[] {
  // /opt is left out: this container refreshes its own browser libraries there. /tmp too: other
  // test workers write there, and the daemon's TMPDIR points inside the test $HOME.
  const roots = ["/var/tmp", "/etc", "/usr", "/root"].filter(existsSync);
  let found = "";
  try {
    found = execFileSync("find", [...roots, "-xdev", "-newer", marker, "-type", "f"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch (error) {
    found = String((error as { stdout?: string }).stdout ?? "");
  }
  return found
    .split("\n")
    .filter(Boolean)
    .filter((file) => !allowed.some((dir) => file === dir || file.startsWith(`${dir}/`)));
}

// Issue #37 (D8): `--daemon --run-due` runs what is due with Jarvis closed, then quits; the
// single-instance lock keeps a second runner out; nothing is written outside $HOME.
test("a scheduled task runs while Jarvis is closed, never by two runners", async () => {
  test.setTimeout(300_000);
  const homeDir = await mkdtemp(join(tmpdir(), "jarvis-daemon-home-"));
  const userDataDir = join(homeDir, ".config", "Jarvis");
  const agentDir = join(userDataDir, "agent");
  await mkdir(join(homeDir, "tmp"), { recursive: true });
  const server = await startScriptedOpenAiServer((request) =>
    lastUser(request).includes("Résume la journée")
      ? { text: "Journée résumée" }
      : { text: "Titre" },
  );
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
          apiKey: "unused",
          models: [{ id: "scripted", contextWindow: 100_000, maxTokens: 1_000 }],
        },
      },
    }),
  );
  const workspace = await makeWorkspace("daemon-tasks");
  const options: LaunchDesktopOptions = {
    agentDir,
    initialWorkspaces: [workspace],
    scrubProviderEnv: true,
    testMode: "background",
    envOverrides: { HOME: homeDir, TMPDIR: join(homeDir, "tmp"), XDG_CONFIG_HOME: undefined },
  };
  const ran = () =>
    server.requests.filter((request) => lastUser(request).includes("Résume la journée"));
  let background: ChildProcess | undefined;
  try {
    // 1. A task due in a minute, created with Jarvis open; then Jarvis is closed.
    const dueAt = Date.now() + 60_000;
    const first = await launchDesktop(userDataDir, options);
    try {
      const window = await first.firstWindow();
      const state = await getDesktopState(window);
      const workspaceId = state.selectedWorkspaceId ?? state.workspaces[0]!.id;
      await window.evaluate((input) => globalThis.window.piApp.createScheduledTask(input), {
        title: "Rapport du soir",
        instruction: "Résume la journée",
        schedule: { kind: "once" as const, at: new Date(dueAt).toISOString() },
        target: { kind: "new-thread" as const, workspaceId },
      });
      expect((await getDesktopState(window)).scheduledTasks).toHaveLength(1);
    } finally {
      await first.close();
    }

    // 2. Jarvis started at login without a window holds the lock: the daemon leaves at once.
    background = await spawnDesktopProcess(userDataDir, options, ["--background"]);
    await new Promise((resolve) => setTimeout(resolve, 6_000));
    expect(background.exitCode).toBeNull();
    const second = await spawnDesktopProcess(userDataDir, options, ["--daemon", "--run-due"]);
    expect(await exited(second, 30_000)).toBe(0);
    background.kill("SIGTERM");
    await exited(background, 30_000).catch(() => undefined);
    background = undefined;
    expect(ran()).toHaveLength(0);

    // 3. Once it is due, the daemon runs it with Jarvis closed, then quits by itself.
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, dueAt - Date.now() + 2_000)));
    const marker = join(homeDir, "marker");
    await writeFile(marker, "");
    const daemon = await spawnDesktopProcess(userDataDir, options, ["--daemon", "--run-due"]);
    expect(await exited(daemon, 150_000)).toBe(0);
    expect(ran().length).toBeGreaterThan(0);
    expect(
      writtenOutside(marker, [
        homeDir,
        workspace,
        "/tmp/claude-0",
        "/root/.claude",
        "/root/.cache",
      ]),
    ).toEqual([]);

    // 4. Jarvis, reopened, shows the run and its thread.
    const reopened = await launchDesktop(userDataDir, options);
    try {
      const window = await reopened.firstWindow();
      await expect
        .poll(async () => (await getDesktopState(window)).scheduledTasks[0]?.lastRunAt)
        .toBeTruthy();
    } finally {
      await reopened.close();
    }
  } finally {
    background?.kill("SIGKILL");
    await server.close();
  }
});

// The setting installs the systemd --user timer under $HOME, and says when the computer has no
// systemd --user: tasks then run while Jarvis is open (D8 fallback).
test("the setting installs the timer under HOME, or says tasks run while Jarvis is open", async () => {
  test.setTimeout(120_000);
  const homeDir = await mkdtemp(join(tmpdir(), "jarvis-integration-home-"));
  const userDataDir = join(homeDir, ".config", "Jarvis");
  await mkdir(userDataDir, { recursive: true });
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [await makeWorkspace("background-setting")],
    testMode: "background",
    envOverrides: { JARVIS_TEST_INTEGRATION_HOME: homeDir },
  });
  try {
    const window = await harness.firstWindow();
    await window.keyboard.press(desktopShortcut(","));
    const surface = window.getByTestId("settings-surface");
    await surface.getByRole("button", { name: "Application", exact: true }).click();
    const toggle = surface.getByRole("switch", {
      name: "Run scheduled tasks while Jarvis is closed",
      exact: true,
    });
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect(toggle).toBeChecked();
    const units = join(homeDir, ".config", "systemd", "user");
    await expect.poll(() => existsSync(join(units, "jarvis-tasks.timer"))).toBe(true);
    expect(await readFile(join(units, "jarvis-tasks.service"), "utf8")).toContain(
      "--daemon --run-due",
    );
    // Only the timer: Jarvis does not add itself to the session's startup.
    expect(existsSync(join(homeDir, ".config", "autostart", "jarvis.desktop"))).toBe(false);
    // This container has no systemd --user session: the page says tasks run while open.
    await expect(surface).toContainText(
      "systemd --user is not available on this computer: tasks run only while Jarvis is open.",
    );
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect.poll(() => existsSync(join(units, "jarvis-tasks.timer"))).toBe(false);
    expect(existsSync(join(units, "jarvis-tasks.service"))).toBe(false);
  } finally {
    await harness.close();
  }
});
