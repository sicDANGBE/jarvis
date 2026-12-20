import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { request } from "node:http";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { DEFAULT_NETWORK_POLICY, NetworkGateway } from "../../electron/jarvis/network-gateway";
import {
  exposesPrivateFolder,
  mcpLaunchPaths,
  sandboxArgv,
  sandboxPolicy,
  sandboxShellCommand,
  sandboxStatus,
  shellQuote,
} from "../../electron/jarvis/sandbox";
import { SandboxProxy } from "../../electron/jarvis/sandbox-proxy";
import type { NetworkActivityEvent } from "../../contracts/network";

const config = { mode: "required" as const, readPaths: ["/srv/outils"], writePaths: [] };

test("policy: system read-only, the discussion's folder writable, network through the proxy", () => {
  const policy = sandboxPolicy({
    config,
    folders: ["/home/alice/projet"],
    proxyPort: 4242,
    home: "/home/alice",
    temp: "/tmp",
  });
  expect(policy.mode).toBe("required");
  expect(policy.read).toEqual(
    expect.arrayContaining(["/usr", "/etc", "/home/alice/.gitconfig", "/srv/outils"]),
  );
  expect(policy.write).toEqual(expect.arrayContaining(["/home/alice/projet", "/tmp", "/dev/null"]));
  // Nothing grants Jarvis's folder, SSH keys or the whole home folder.
  for (const path of [...policy.read, ...policy.write]) {
    expect(path).not.toBe("/home/alice");
    expect(path.startsWith("/home/alice/.config/Jarvis")).toBe(false);
    expect(path.startsWith("/home/alice/.ssh")).toBe(false);
  }
  expect(policy.proxyPort).toBe(4242);
  expect(policy.env.HTTPS_PROXY).toBe("http://127.0.0.1:4242");
  // No proxy: no network at all.
  const offline = sandboxPolicy({ config, folders: [], proxyPort: undefined });
  expect(offline.proxyPort).toBeUndefined();
  expect(offline.env.HTTPS_PROXY).toBeUndefined();
});

test("an assistant's folders replace the writable ones, which stay readable (#99)", () => {
  const configured = { ...config, writePaths: ["/srv/partage"] };
  const policy = sandboxPolicy({
    config: configured,
    folders: ["/home/alice/projet/rapports"],
    proxyPort: undefined,
    readOnlyFolders: ["/home/alice/projet", "/srv/partage"],
    temp: "/tmp",
  });
  expect(policy.read).toEqual(expect.arrayContaining(["/home/alice/projet", "/srv/partage"]));
  expect(policy.write).toContain("/home/alice/projet/rapports");
  expect(policy.write).toContain("/tmp");
  expect(policy.write).not.toContain("/srv/partage");
  expect(policy.write).not.toContain("/home/alice/projet");
});

test("the wrapped command keeps the original intact, quotes included", () => {
  const policy = sandboxPolicy({ config, folders: ["/w"], proxyPort: undefined });
  expect(shellQuote("it's")).toBe(`'it'\\''s'`);
  const command = sandboxShellCommand("/opt/jarvis-sandbox", policy, `echo "a b" 'c' && ls`);
  const words = execFileSync("/bin/bash", ["-c", `printf '%s\\n' ${command}`], { encoding: "utf8" })
    .trimEnd()
    .split("\n");
  expect(words.slice(0, 2)).toEqual(["/opt/jarvis-sandbox", "--policy"]);
  expect(words.slice(3)).toEqual(["--", "/bin/bash", "-c", `echo "a b" 'c' && ls`]);
  const decoded = JSON.parse(Buffer.from(words[2]!, "base64").toString("utf8")) as {
    write: string[];
  };
  expect(decoded.write).toContain("/w");
  expect(sandboxArgv("/opt/s", policy, ["node", "server.js"]).slice(-3)).toEqual([
    "--",
    "node",
    "server.js",
  ]);
});

test("a stdio MCP server reaches what its own configuration names", () => {
  const kinds: Record<string, "file" | "directory"> = {
    "/home/alice/mcp/server.js": "file",
    "/home/alice/notes": "directory",
    "/opt/node/bin/node": "file",
  };
  expect(
    mcpLaunchPaths(
      "/opt/node/bin/node",
      ["/home/alice/mcp/server.js", "/home/alice/notes", "--port", "relative/x"],
      (path) => kinds[path],
    ),
  ).toEqual({ read: ["/opt/node/bin", "/home/alice/mcp"], write: ["/home/alice/notes"] });
});

test("status shown in Settings", () => {
  expect(sandboxStatus("required", { landlock: 7, network: true }).layer).toBe("landlock");
  expect(sandboxStatus("required", { landlock: 3, network: false }).layer).toBe("no-network");
  expect(sandboxStatus("preferred", undefined).layer).toBe("unavailable");
  expect(sandboxStatus("off", { landlock: 7, network: true }).layer).toBe("off");
});

test("the proxy applies the gateway and tells the user", async () => {
  const events: NetworkActivityEvent[] = [];
  const gateway = new NetworkGateway(DEFAULT_NETWORK_POLICY, (event) => events.push(event));
  const proxy = new SandboxProxy(gateway);
  const port = await proxy.start();
  try {
    // An Internet address (TEST-NET-3, never routed) is refused in intranet mode, and reported.
    const status = await new Promise<number>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, method: "CONNECT", path: "203.0.113.7:443" });
      req.on("connect", (response, socket) => {
        socket.destroy();
        resolve(response.statusCode ?? 0);
      });
      req.on("response", (response) => resolve(response.statusCode ?? 0));
      req.on("error", reject);
      req.end();
    });
    expect(status).toBe(403);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ source: "sandbox", host: "203.0.113.7", allowed: false });
  } finally {
    proxy.stop();
  }
});

test("the proxy lets an intranet host through, and tells the user too", async () => {
  const events: NetworkActivityEvent[] = [];
  const gateway = new NetworkGateway(DEFAULT_NETWORK_POLICY, (event) => events.push(event));
  const proxy = new SandboxProxy(gateway);
  const port = await proxy.start();
  try {
    const req = request({ host: "127.0.0.1", port, method: "CONNECT", path: "10.255.255.1:443" });
    req.on("error", () => undefined);
    req.end();
    await expect.poll(() => events.length).toBe(1);
    expect(events[0]).toMatchObject({ source: "sandbox", host: "10.255.255.1", allowed: true });
    req.destroy();
  } finally {
    proxy.stop();
  }
});

test("a folder that holds credentials is never opened to the agent", () => {
  const home = mkdtempSync(join(tmpdir(), "jarvis-home-"));
  for (const name of [".ssh", "projets/api", ".config/Jarvis"])
    mkdirSync(join(home, name), { recursive: true });
  symlinkSync(join(home, ".ssh"), join(home, "projets", "cles"));
  const exposes = (path: string) =>
    exposesPrivateFolder(path, { home, userData: join(home, ".config", "Jarvis") });
  expect(exposes(join(home, "projets", "api"))).toBe(false);
  expect(exposes("/srv/outils")).toBe(false);
  for (const path of ["/", home, join(home, ".ssh"), join(home, ".config", "Jarvis", "agent")])
    expect(exposes(path), path).toBe(true);
  expect(exposes(join(home, "projets", "cles"))).toBe(true);
});

const launcher = join(__dirname, "../../../../native/jarvis-sandbox/target/release/jarvis-sandbox");
test("the launcher refuses Jarvis's folder and writes outside the discussion", () => {
  test.skip(!existsSync(launcher), "jarvis-sandbox not built (cargo build --release)");
  const probe = JSON.parse(execFileSync(launcher, ["--probe"], { encoding: "utf8" })) as {
    landlock: number;
  };
  test.skip(probe.landlock === 0, "Landlock unavailable on this kernel");
  const folder = execFileSync("mktemp", ["-d"], { encoding: "utf8" }).trim();
  const policy = sandboxPolicy({ config, folders: [folder], proxyPort: undefined });
  const run = (command: string) =>
    execFileSync(
      "/bin/bash",
      ["-c", `${sandboxShellCommand(launcher, policy, command)} 2>&1; echo "exit=$?"`],
      {
        encoding: "utf8",
      },
    );
  expect(run(`echo ok > ${folder}/a.txt && cat ${folder}/a.txt`)).toContain("ok");
  // Names can be listed (#79), contents cannot be read.
  expect(run("cat ~/.ssh/* ~/.config/*/*")).toMatch(/Permission denied|No such file/);
  expect(run("echo x > ~/sandbox-escape.txt")).toMatch(/Permission denied/);
  expect(run("env | grep -c -i token")).toContain("0");
});

test("a client that hangs up never crashes the proxy", async () => {
  const gateway = new NetworkGateway(DEFAULT_NETWORK_POLICY, () => undefined);
  const proxy = new SandboxProxy(gateway);
  const port = await proxy.start();
  const failures: unknown[] = [];
  const onError = (error: unknown) => failures.push(error);
  process.on("uncaughtException", onError);
  try {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await new Promise<void>((resolve) => {
        const req = request({
          host: "127.0.0.1",
          port,
          method: "CONNECT",
          path: "203.0.113.7:443",
        });
        req.on("connect", (_response, socket) => {
          socket.resetAndDestroy();
          resolve();
        });
        req.on("response", () => resolve());
        req.on("error", () => resolve());
        req.end();
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(failures).toEqual([]);
  } finally {
    process.off("uncaughtException", onError);
    proxy.stop();
  }
});
