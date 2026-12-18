import { expect, test } from "@playwright/test";

import { decide, floorVerdict, riskClass } from "../../electron/jarvis/approvals";
import { hostEnv, runHostCommand, truncateMiddle } from "../../electron/jarvis/host-command";
import { ManagedSettings } from "../../electron/jarvis/managed-settings";
import { sandboxPolicy } from "../../electron/jarvis/sandbox";

const floorContext = {
  jarvisDir: "/home/a/.config/Jarvis",
  cwd: "/home/a/projet",
  writtenFiles: new Set<string>(),
  looksLikeSecret: () => false,
  home: "/home/a",
  temp: "/tmp",
};

test("the sandbox shows the computer: /var, the home folder's names, writable caches", () => {
  const policy = sandboxPolicy({
    config: { mode: "required", readPaths: [], writePaths: [] },
    folders: ["/home/a/projet"],
    proxyPort: undefined,
    home: "/home/a",
    temp: "/tmp",
  });
  expect(policy.read).toContain("/var");
  expect(policy.list).toEqual(["/home/a"]);
  expect(policy.read).not.toContain("/home/a");
  expect(policy.write).not.toContain("/home/a");
  expect(policy.env.XDG_CACHE_HOME).toBe("/tmp/jarvis-sandbox-cache/xdg");
  expect(policy.env.XDG_STATE_HOME).toBe("/tmp/jarvis-sandbox-cache/state");
});

test("host_command always asks a human, even in full access, and is never granted ahead", () => {
  expect(riskClass("host_command")).toBe("exec");
  const floor = floorVerdict("host_command", { command: "docker ps" }, floorContext);
  expect(floor.kind).toBe("human");
  const decision = decide({
    toolName: "host_command",
    input: { command: "docker ps" },
    mode: "full",
    config: { allowedTools: ["host_command"], commandPrefixes: ["docker"] },
    floor,
    granted: { tools: new Set(["host_command"]), commands: new Set(["docker ps"]) },
  });
  expect(decision).toMatchObject({ kind: "ask", floor: true });
  // The floor rules still apply: no elevation, no Jarvis files.
  expect(floorVerdict("host_command", { command: "sudo ls" }, floorContext).kind).toBe("deny");
  expect(
    floorVerdict("host_command", { command: "cat ~/.config/Jarvis/vault.json" }, floorContext).kind,
  ).toBe("deny");
  // Turned off by the agency: refused without asking.
  expect(
    floorVerdict("host_command", { command: "ls" }, { ...floorContext, hostCommands: false }).kind,
  ).toBe("deny");
});

test("a host command gets no secret-like variable, and long outputs keep both ends", async () => {
  const env = hostEnv(
    { PATH: "/usr/bin", LITELLM_API_KEY: "x", GITHUB_TOKEN: "y", LANG: "fr_FR.UTF-8" },
    { HTTPS_PROXY: "http://127.0.0.1:4242" },
  );
  expect(Object.keys(env).sort()).toEqual(["HTTPS_PROXY", "LANG", "PATH"]);
  const text = `${"a".repeat(50)}${"b".repeat(50)}`;
  const cut = truncateMiddle(text, 20);
  expect(cut.startsWith("a".repeat(10))).toBe(true);
  expect(cut.endsWith("b".repeat(10))).toBe(true);
  expect(cut).toContain("80 characters omitted");
  const result = await runHostCommand({
    command: "echo hôte-$((20+22)); exit 3",
    cwd: "/tmp",
    timeoutMs: 10_000,
    env: hostEnv(process.env),
  });
  expect(result).toMatchObject({ exitCode: 3, timedOut: false });
  expect(result.output).toContain("hôte-42");
  const slow = await runHostCommand({
    command: "sleep 5",
    cwd: "/tmp",
    timeoutMs: 200,
    env: hostEnv(process.env),
  });
  expect(slow.timedOut).toBe(true);
});

test("the agency can turn host commands off; folders stay absolute paths", () => {
  const settings = new ManagedSettings(
    { "sandbox.hostCommands": { value: false, locked: true } },
    "/nonexistent/jarvis-settings.json",
  );
  expect(settings.getBoolean("sandbox.hostCommands")).toBe(false);
  expect(() => settings.set("sandbox.hostCommands", true)).toThrow();
  const user = new ManagedSettings({}, "/nonexistent/jarvis-settings.json");
  expect(user.getBoolean("sandbox.hostCommands")).toBe(true);
});
