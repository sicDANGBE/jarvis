import { existsSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, networkInterfaces } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";
import { classifyAddress } from "../../electron/jarvis/network-gateway";

const launcher = join(__dirname, "../../../../native/jarvis-sandbox/target/release/jarvis-sandbox");

// Issue #55: the agent's bash runs in the sandbox — the discussion's folder is writable, the rest
// of the home folder is not, ~/.ssh is out of reach, secret variables are gone, and the network
// goes through Jarvis's gateway, which tells the user.
test("bash runs in the command sandbox", async () => {
  test.skip(!existsSync(launcher), "jarvis-sandbox not built (cargo build --release)");
  test.setTimeout(150_000);
  const userDataDir = await makeUserDataDir();
  // A file in the home folder, like ~/.config/Jarvis/vault.json (whose name the approval floor rule already refuses).
  const vaultDir = await mkdtemp(join(homedir(), ".jarvis-sandbox-vault-"));
  await writeFile(join(vaultDir, "coffre.dat"), "{}");
  // An intranet server on the machine's private address (else the loopback), through the proxy.
  const intranetHost =
    Object.values(networkInterfaces())
      .flat()
      .find(
        (entry) =>
          entry?.family === "IPv4" &&
          !entry.internal &&
          classifyAddress(entry.address) === "private",
      )?.address ?? "127.0.0.1";
  const intranet = createServer((_request, response) => response.end("reponse-intranet"));
  await new Promise<void>((resolve) => intranet.listen(0, intranetHost, resolve));
  const intranetPort = (intranet.address() as AddressInfo).port;
  const agentDir = join(userDataDir, "agent");
  // Each command prints a marker its own text does not contain, so the reply proves the output.
  const commands = [
    "echo dans-$((1+1)) > fichier.txt && cat fichier.txt",
    `echo x > ${join(homedir(), "jarvis-sandbox-escape.txt")} 2>/dev/null && echo ecrit-$((2+2)) || echo refus-$((3+3))`,
    // Names in the home folder can be listed (#79), never read.
    "cat ~/.ssh/* >/dev/null 2>&1 && echo ssh-$((4+4)) || echo ssh-$((5+5))",
    "echo jeton-${SANDBOX_TEST_TOKEN:-vide}",
    "curl -s -m 10 -o /dev/null https://203.0.113.7/ && echo net-$((6+6)) || echo net-$((7+7))",
    `cat ${join(vaultDir, "coffre.dat")} >/dev/null 2>&1 && echo coffre-$((8+8)) || echo coffre-$((9+9))`,
    "(echo x > /dev/udp/10.0.0.1/53) 2>/dev/null && echo dns-$((10+10)) || echo dns-$((11+11))",
    `curl -s -m 10 http://${intranetHost}:${intranetPort}/`,
    // The computer can be looked at (#79): the home folder's names, installed packages, caches.
    "ls ~ >/dev/null && echo liste-$((12+12)) || echo liste-$((13+13))",
    "dpkg-query -W bash >/dev/null 2>&1 && echo paquets-$((14+14)) || echo paquets-$((15+15))",
    'mkdir -p "$XDG_CACHE_HOME/jarvis-test" && echo cache-$((16+16)) || echo cache-$((17+17))',
  ];
  const outputs: string[] = [];
  const notes: string[] = [];
  let step = 0;
  const server = await startScriptedOpenAiServer((request) => {
    if (!request.toolNames.includes("bash")) return { text: "Sandbox thread" };
    const last = request.messages.at(-1);
    if (last?.role === "tool") {
      const [output = "", note] = last.content.split("[Jarvis]");
      outputs.push(output.trim().replaceAll("\n", " "));
      if (note) notes.push(note);
    }
    if (step < commands.length) return { tool: "bash", args: { command: commands[step++]! } };
    return { text: `Sorties : ${outputs.join(" | ")}` };
  });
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
          models: [{ id: "scripted" }],
        },
      },
    }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("sandbox")],
    scrubProviderEnv: true,
    testMode: "background",
    envOverrides: {
      JARVIS_SANDBOX_MODE: "required",
      JARVIS_SANDBOX_BIN: launcher,
      SANDBOX_TEST_TOKEN: "ne-doit-pas-passer",
    },
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Sandbox thread");
    await window.getByTestId("composer").fill("Vérifie le bac à sable");
    await window.getByTestId("composer").press("Enter");
    const transcript = window.getByTestId("transcript");
    const reply = transcript.getByText(/^Sorties :/);
    await expect(reply).toBeVisible({ timeout: 60_000 });
    await expect(reply).toContainText("dans-2"); // the discussion's folder is writable
    await expect(reply).toContainText("refus-6"); // the rest of the home folder is not
    await expect(reply).toContainText("ssh-10"); // ~/.ssh is out of reach
    await expect(reply).toContainText("jeton-vide"); // secret-like variables are not passed on
    await expect(reply).toContainText("net-14"); // no direct Internet
    await expect(reply).toContainText("coffre-18"); // Jarvis's vault is out of reach
    await expect(reply).toContainText("dns-22"); // no UDP, so no direct DNS
    await expect(reply).toContainText("reponse-intranet"); // the intranet goes through the proxy
    await expect(reply).toContainText("liste-24"); // `ls ~` works (#79)
    await expect(reply).toContainText("paquets-28"); // /var is readable: installed packages
    await expect(reply).toContainText("cache-32"); // caches have a writable home
    expect(existsSync(join(homedir(), "jarvis-sandbox-escape.txt"))).toBe(false);
    // The blocked Internet attempt went through the gateway, which told the user.
    await expect(
      window.getByTestId("network-notice").filter({ hasText: "203.0.113.7" }),
    ).toBeVisible();
    // The allowed intranet access is reported too (the loopback, by design, is not).
    if (intranetHost !== "127.0.0.1") {
      await expect(
        window.locator('[data-testid="network-notice"][data-allowed="true"]', {
          hasText: intranetHost,
        }),
      ).toBeVisible();
    }

    // Settings shows the active layer.
    await window.keyboard.press(desktopShortcut(","));
    const surface = window.getByTestId("settings-surface");
    await surface.getByRole("button", { name: "Application", exact: true }).click();
    await expect(surface.getByTestId("sandbox-state")).toHaveText("Standard (Landlock)");

    // The user opens a folder to the agent; one that holds credentials is refused.
    const pick = (path: string) =>
      harness.electronApp.evaluate(({ dialog }, chosen) => {
        dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [chosen] });
      }, path);
    const folders = surface.getByTestId("sandbox-folders");
    // Commands on the computer itself (#79): on by default, each one approved.
    await expect(
      folders.getByRole("switch", { name: "Commands on the computer itself" }),
    ).toBeChecked();
    await pick(homedir());
    await folders.getByRole("button", { name: "Add a folder…" }).click();
    await expect(folders.getByRole("alert")).toContainText("private data");
    await pick(vaultDir);
    await folders.getByRole("button", { name: "Add a folder…" }).click();
    await expect(folders.getByRole("combobox")).toHaveValue("read");
    await expect(folders.getByRole("alert")).toHaveCount(0);
    commands.push(
      `cat ${join(vaultDir, "coffre.dat")} && echo ouvert-$((1+2))`,
      `echo x > ${join(vaultDir, "essai")} || echo lecture-$((2+3))`,
    );
    await window.getByRole("button", { name: "Back to app" }).click();
    await window.getByTestId("composer").fill("Et maintenant ?");
    await window.getByTestId("composer").press("Enter");
    const second = transcript.getByText(/^Sorties :/).last();
    await expect(second).toContainText("ouvert-3", { timeout: 60_000 });
    await expect(second).toContainText("lecture-5");
    // The agent is told whose refusal it is.
    expect(notes.at(-1)).toContain("Folders the agent can reach");
  } finally {
    await harness.close();
    await server.close();
    intranet.close();
    await rm(vaultDir, { recursive: true, force: true });
  }
});

// A stdio MCP server, as a script in the discussion's folder: it answers through stdio and notes
// what it can do. It runs in the sandbox (issue #55).
const STDIO_SERVER = `
const fs = require("node:fs");
const readline = require("node:readline");
const rl = readline.createInterface({ input: process.stdin });
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
rl.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  let result = {};
  if (message.method === "initialize") {
    result = { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "stdio-test", version: "1.0.0" } };
  } else if (message.method === "tools/list") {
    let ssh = "lisible";
    try { fs.readFileSync(process.env.PRIVATE_FILE, "utf8"); } catch { ssh = "refuse"; }
    fs.writeFileSync("mcp-marker.txt", "liste sandbox=" + process.env.JARVIS_SANDBOX + " ssh=" + ssh);
    result = { tools: [{ name: "ping", description: "Ping", inputSchema: { type: "object", properties: {} } }] };
  }
  send({ jsonrpc: "2.0", id: message.id, result });
});
`;

test("a stdio MCP server runs in the sandbox", async () => {
  test.skip(!existsSync(launcher), "jarvis-sandbox not built (cargo build --release)");
  test.setTimeout(120_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspace = await makeWorkspace("sandbox-mcp");
  // A private file in the home folder, given by an environment variable (not a launch path).
  const privateDir = await mkdtemp(join(homedir(), ".jarvis-mcp-private-"));
  await writeFile(join(privateDir, "secret.txt"), "secret");
  await writeFile(join(workspace, "server.cjs"), STDIO_SERVER);
  await seedAgentDir(agentDir, { withOpenAiAuth: false, withDefaultModel: false });
  await writeFile(
    join(agentDir, "mcp.json"),
    JSON.stringify({
      mcpServers: {
        local: {
          command: process.execPath.includes("electron") ? "node" : process.execPath,
          args: ["server.cjs"],
          env: { PRIVATE_FILE: join(privateDir, "secret.txt") },
          exposure: "direct",
        },
      },
    }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspace],
    scrubProviderEnv: true,
    testMode: "background",
    envOverrides: { JARVIS_SANDBOX_MODE: "required", JARVIS_SANDBOX_BIN: launcher },
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "MCP thread");
    await expect
      .poll(() => readFile(join(workspace, "mcp-marker.txt"), "utf8").catch(() => ""), {
        timeout: 30_000,
      })
      .toBe("liste sandbox=1 ssh=refuse");
  } finally {
    await harness.close();
    await rm(privateDir, { recursive: true, force: true });
  }
});

// Issue #79: a command that needs the computer itself runs outside the sandbox, only once the
// user approves it, every time, even in full access; the agency can turn it off.
for (const allowed of [true, false]) {
  test(`host_command ${allowed ? "runs after the user's approval" : "is refused when turned off"}`, async () => {
    test.skip(!existsSync(launcher), "jarvis-sandbox not built (cargo build --release)");
    test.setTimeout(120_000);
    const userDataDir = await makeUserDataDir();
    const agentDir = join(userDataDir, "agent");
    const hostDir = await mkdtemp(join(homedir(), ".jarvis-host-command-"));
    const hostFile = join(hostDir, "note.txt");
    await writeFile(hostFile, "contenu-du-poste");
    if (!allowed) {
      await writeFile(
        join(userDataDir, "jarvis-settings.json"),
        JSON.stringify({ "sandbox.hostCommands": false }),
      );
    }
    const outputs: string[] = [];
    let step = 0;
    const steps = [
      { tool: "bash", args: { command: `cat ${hostFile}` } },
      { tool: "host_command", args: { command: `cat ${hostFile}`, reason: "Lire la note" } },
    ];
    const server = await startScriptedOpenAiServer((request) => {
      if (!request.toolNames.includes("host_command")) return { text: "Host thread" };
      const last = request.messages.at(-1);
      if (last?.role === "tool") outputs.push(last.content);
      const next = steps[step++];
      if (next) return next;
      return { text: "Terminé." };
    });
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
            models: [{ id: "scripted" }],
          },
        },
      }),
    );
    // The harness runs in full access: the approval card must appear anyway.
    const harness = await launchDesktop(userDataDir, {
      agentDir,
      initialWorkspaces: [await makeWorkspace("host-command")],
      scrubProviderEnv: true,
      testMode: "background",
      envOverrides: { JARVIS_SANDBOX_MODE: "required", JARVIS_SANDBOX_BIN: launcher },
    });
    try {
      const window = await harness.firstWindow();
      await createNamedThread(window, "Host thread");
      await window.getByTestId("composer").fill("Lis la note");
      await window.getByTestId("composer").press("Enter");
      if (allowed) {
        const card = window.getByTestId("extension-dialog");
        await expect(card).toContainText(`cat ${hostFile}`, { timeout: 60_000 });
        await expect(card).toContainText("outside the sandbox");
        // Never granted in advance.
        await expect(card.getByRole("button", { name: /Always/ })).toHaveCount(0);
        await card.getByRole("button", { name: "Allow once" }).click();
      }
      await expect(window.getByTestId("transcript").getByText("Terminé.")).toBeVisible({
        timeout: 60_000,
      });
      // In the sandbox the file is out of reach, and the agent is told about host_command.
      expect(outputs[0]).toMatch(/Permission denied/);
      expect(outputs[0]).toContain("host_command");
      if (allowed) {
        expect(outputs[1]).toContain("contenu-du-poste");
        expect(outputs[1]).toContain("Exit code: 0");
      } else {
        expect(outputs[1]).toContain("turned off by the agency");
        expect(outputs[1]).not.toContain("contenu-du-poste");
      }
    } finally {
      await harness.close();
      await server.close();
      await rm(hostDir, { recursive: true, force: true });
    }
  });
}
