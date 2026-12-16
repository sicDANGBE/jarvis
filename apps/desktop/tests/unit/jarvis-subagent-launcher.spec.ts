import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";

interface Invocation {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
}
const require = createRequire(__filename);
const { resolvePiInvocation } = require("../../resources/pi-subagent-launcher.cjs") as {
  resolvePiInvocation: (args: readonly string[], runtime: unknown) => Invocation;
};

// Issue #38: the child runs on Jarvis's own runtime, with nothing else installed.
test("un sous-agent démarre sur le runtime embarqué, sans Node ni Pi dans le PATH", async () => {
  const electron = require("electron") as unknown as string;
  const invocation = resolvePiInvocation(["--version"], {
    env: { HOME: tmpdir(), PATH: "/nowhere", PI_OFFLINE: "1" },
    versions: { electron: "37" },
    argv: [electron],
    execPath: electron,
    platform: process.platform,
    resourcesPath: join(tmpdir(), "absent"),
  });
  expect(invocation.command).toBe(electron);
  expect(invocation.env.ELECTRON_RUN_AS_NODE).toBe("1");
  const { stdout, stderr } = await promisify(execFile)(invocation.command, [...invocation.args], {
    env: invocation.env as NodeJS.ProcessEnv,
    timeout: 30_000,
  });
  expect(`${stdout}${stderr}`).toMatch(/\d+\.\d+\.\d+/);
});

test("un Pi choisi explicitement reste prioritaire", () => {
  const invocation = resolvePiInvocation(["x"], {
    env: { PI_SUBAGENT_CLI: __filename, PI_SUBAGENT_NODE: "/usr/bin/node" },
    versions: { electron: "37" },
    argv: ["jarvis"],
    execPath: "/opt/jarvis",
    platform: "linux",
  });
  expect(invocation.command).toBe("/usr/bin/node");
  expect(invocation.env.ELECTRON_RUN_AS_NODE).toBeUndefined();
});
