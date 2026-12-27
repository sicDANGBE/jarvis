import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { BackgroundTasks } from "../../electron/jarvis/background-tasks";
import { parseLaunchMode, waitUntilIdle } from "../../electron/jarvis/launch-mode";
import type { SystemctlRunner } from "../../electron/jarvis/user-daemon";

function fakeSystemctl(ok = true) {
  const calls: string[][] = [];
  const run: SystemctlRunner = async (args) => {
    calls.push([...args]);
    return { ok, output: ok ? "" : "Failed to connect to bus: No medium found" };
  };
  return { calls, run };
}

test.describe("tâches planifiées application fermée (#37, D8)", () => {
  test("le mode de lancement se lit dans les arguments", () => {
    expect(parseLaunchMode(["/opt/Jarvis.AppImage"])).toBe("window");
    expect(parseLaunchMode(["jarvis", "--daemon", "--run-due"])).toBe("run-due");
    expect(parseLaunchMode(["jarvis", "--run-due", "--daemon"])).toBe("run-due");
    expect(parseLaunchMode(["jarvis", "--daemon"])).toBe("window");
    expect(parseLaunchMode(["jarvis", "--background"])).toBe("background");
  });

  test("l'attente conclut après plusieurs passages au repos, ou rend la main au délai", async () => {
    let clock = 0;
    const timeline = [true, true, false, true, false, false, false];
    let index = 0;
    const idle = await waitUntilIdle({
      busy: () => timeline[index++] ?? false,
      sleep: async (ms) => {
        clock += ms;
      },
      now: () => clock,
    });
    expect(idle).toBe(true);
    expect(index).toBe(7);

    clock = 0;
    const late = await waitUntilIdle({
      busy: () => true,
      timeoutMs: 5_000,
      sleep: async (ms) => {
        clock += ms;
      },
      now: () => clock,
    });
    expect(late).toBe(false);
  });

  test("activé : minuterie sous $HOME, sans démarrage de session ; désactivé : tout est retiré", async () => {
    const home = mkdtempSync(join(tmpdir(), "jarvis-bg-"));
    try {
      let enabled = true;
      const systemctl = fakeSystemctl();
      const tasks = new BackgroundTasks({
        supported: true,
        homeDir: home,
        enabled: () => enabled,
        launchPath: () => "/home/anne/Applications/Jarvis.AppImage",
        systemctl: systemctl.run,
        env: {},
        uid: 1000,
      });
      await tasks.sync();
      expect(await tasks.state()).toEqual({ supported: true, enabled: true, daemon: true });
      const units = join(home, ".config", "systemd", "user");
      expect(readFileSync(join(units, "jarvis-tasks.service"), "utf8")).toContain(
        'ExecStart="/home/anne/Applications/Jarvis.AppImage" --daemon --run-due',
      );
      expect(readFileSync(join(units, "jarvis-tasks.timer"), "utf8")).toContain(
        "OnUnitActiveSec=5min",
      );
      expect(existsSync(join(home, ".config", "autostart", "jarvis.desktop"))).toBe(false);
      expect(systemctl.calls).toEqual([
        ["daemon-reload"],
        ["enable", "--now", "jarvis-tasks.timer"],
      ]);

      enabled = false;
      await tasks.sync();
      expect(await tasks.state()).toEqual({ supported: true, enabled: false, daemon: false });
      expect(existsSync(join(units, "jarvis-tasks.service"))).toBe(false);
      expect(existsSync(join(units, "jarvis-tasks.timer"))).toBe(false);

      // Nothing installed: switching off touches nothing and calls nothing.
      systemctl.calls.length = 0;
      await tasks.sync();
      expect(systemctl.calls).toEqual([]);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("sans systemd --user, l'état le dit ; root est refusé ; hors Linux, rien n'est écrit", async () => {
    const home = mkdtempSync(join(tmpdir(), "jarvis-bg-"));
    try {
      const fallback = new BackgroundTasks({
        supported: true,
        homeDir: home,
        enabled: () => true,
        launchPath: () => "/usr/bin/jarvis",
        systemctl: fakeSystemctl(false).run,
        env: {},
        uid: 1000,
      });
      await fallback.sync();
      expect(await fallback.state()).toMatchObject({
        enabled: true,
        daemon: false,
        detail: expect.stringContaining("No medium found"),
      });

      const asRoot = new BackgroundTasks({
        supported: true,
        homeDir: home,
        enabled: () => true,
        launchPath: () => "/usr/bin/jarvis",
        systemctl: fakeSystemctl().run,
        env: {},
        uid: 0,
      });
      await asRoot.sync();
      expect(await asRoot.state()).toMatchObject({
        daemon: false,
        detail: expect.stringContaining("root"),
      });

      const elsewhere = mkdtempSync(join(tmpdir(), "jarvis-bg-"));
      const unsupported = new BackgroundTasks({
        supported: false,
        homeDir: elsewhere,
        enabled: () => true,
        launchPath: () => "C:\\Jarvis.exe",
        systemctl: fakeSystemctl().run,
      });
      await unsupported.sync();
      expect(await unsupported.state()).toEqual({ supported: false, enabled: true, daemon: false });
      expect(existsSync(join(elsewhere, ".config"))).toBe(false);
      rmSync(elsewhere, { recursive: true, force: true });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
